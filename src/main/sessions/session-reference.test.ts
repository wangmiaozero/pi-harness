import { afterEach, expect, it } from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { SessionManager } from '@earendil-works/pi-coding-agent'
import { SessionService } from './session-service'
import { SessionReferenceAccess } from '../agent/session-reference-tool'
import type { JsonStore } from '../services/storage'
import type { AppSettings } from '@shared/ipc/api-types'
import { WorktreeService } from '../git/worktree-service'
import { FileAccessService } from '../files/file-access-service'

let root: string
let sessions: SessionService
afterEach(async () => {
  await sessions?.close()
  await fs.rm(root, { recursive: true, force: true })
})

async function fixture() {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'session-reference-')))
  const cwd = path.join(root, 'project')
  const other = path.join(root, 'other')
  await Promise.all([cwd, other, path.join(root, 'sessions')].map((dir) => fs.mkdir(dir)))
  const dirs = [path.join(root, 'sessions')]
  const access = new FileAccessService()
  sessions = new SessionService(
    { peek: () => ({ manualConfigDir: root }) } as unknown as JsonStore<AppSettings>,
    new WorktreeService(access),
    access,
    {
      list: async () => (await Promise.all(dirs.map((dir) => SessionManager.listAll(dir)))).flat(),
      close: async () => {}
    }
  )
  const timestamp = '2026-12-23T00:00:00Z'
  const row = (id: string, parentId: string | null, role: string, content: unknown) => ({
    type: 'message',
    id,
    parentId,
    timestamp,
    message: { role, content }
  })
  const transcript = [
    row('a', null, 'user', 'question\n<!--pi-delivery:12345678-1234-1234-1234-123456789abc-->'),
    row('b', 'a', 'user', 'off branch'),
    row('c', 'a', 'assistant', [
      { type: 'thinking', thinking: 'hidden' },
      { type: 'image', data: 'binary', mimeType: 'image/png' },
      { type: 'text', text: 'answer' }
    ]),
    row('d', 'c', 'toolResult', [{ type: 'text', text: 'raw tool' }]),
    row('e', 'd', 'user', 'x'.repeat(15_000))
  ]
  for (const id of ['target', 'source', 'other']) {
    const file = path.join(root, 'sessions', id + '.jsonl')
    const header = { type: 'session', version: 3, id, timestamp, cwd: id === 'other' ? other : cwd }
    await fs.writeFile(
      file,
      [header, ...transcript].map((entry) => JSON.stringify(entry)).join('\n') + '\n'
    )
    sessions.cachePath(id, file)
  }
  const request = (id: string, project: string, leaf?: () => Promise<undefined>) =>
    new SessionReferenceAccess(
      sessions,
      () => id,
      project,
      () => true,
      leaf
    )
  const scope = request('target', cwd)
  const read = (sessionId: string, access = scope) =>
    access.tool().execute('fixture', { sessionId }, undefined, undefined, undefined as never)
  const admit = async (access = scope) => {
    const grant = await access.prepare(['source'], false, undefined, 'prompt')
    access.delivered({ role: 'user', content: grant?.message })
    return grant
  }
  return { request, cwd, dirs, timestamp, transcript, read, admit, scope, other }
}

it('rejects reserved input, counts the marker and fails closed on lost or late delivery', async () => {
  const { read, admit, scope } = await fixture()
  await admit()
  for (const text of ['<!--pi-delivery:fake-->', 'x'.repeat(200_000)])
    await expect(scope.prepare(['source'], true, 'steer', text)).rejects.toThrow()
  const pending = await scope.prepare(['source'], true, 'steer', 'same')
  scope.delivered({ role: 'user', content: 'same' })
  await expect(read('source')).rejects.toThrow('unavailable')
  scope.delivered({ role: 'user', content: [
    { type: 'text', text: pending?.message + '\n\n[Image: original 2x2, displayed at 1x1. Multiply coordinates by 2 to map to original image.]' },
    { type: 'image' }
  ] })
  expect(JSON.stringify(await read('source'))).toContain('answer')
  scope.clear()
  scope.delivered({ role: 'user', content: pending?.message })
  await expect(read('source')).rejects.toThrow('unavailable')
})

it('binds the native new target once its actual session file appears', async () => {
  const { request, cwd, dirs, timestamp, transcript, read, admit } = await fixture()
  const fresh = SessionManager.create(cwd, path.join(root, 'sessions', '--' + cwd.replace(/^[/\\]/, '').replace(/[/\\:]/g, '-') + '--'))
  dirs.push(fresh.getSessionDir())
  const id = fresh.getSessionId()
  const file = fresh.getSessionFile()!
  const pending = new SessionReferenceAccess(sessions, () => id, cwd, () => true, undefined, { id, file })
  await expect(request(id, cwd).prepare(['source'], false, undefined, 'prompt')).rejects.toThrow('unavailable')
  await expect(pending.prepare(['source', 'other'], false, undefined, 'prompt')).rejects.toThrow('unavailable')
  const first = await admit(pending)
  await expect(fs.lstat(file)).rejects.toMatchObject({ code: 'ENOENT' })
  await expect(read('source', pending)).rejects.toThrow('unavailable')
  const header = JSON.stringify({ type: 'session', version: 3, id, timestamp, cwd })
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, [header, ...transcript.map((entry) => JSON.stringify(entry))].join('\n') + '\n')
  expect(JSON.stringify(await read('source', pending))).toContain('answer')
  await fs.rename(file, file + '.old')
  await fs.copyFile(file + '.old', file)
  await expect(read('source', pending)).rejects.toThrow('unavailable')
  first?.release()
  await fs.unlink(file)
  await expect(pending.prepare(['source'], false, undefined, 'prompt')).rejects.toThrow('unavailable')
})

it('reads only selected current-branch messages and revokes access even while a read is pending', async () => {
  const { request, cwd, dirs, read, admit, scope, other } = await fixture()
  await expect(read('source')).rejects.toThrow('unavailable')
  for (const id of ['target', 'other', 'missing'])
    await expect(scope.prepare([id], false, undefined, 'prompt')).rejects.toThrow('unavailable')
  await admit()
  const result = JSON.stringify(await read('source'))
  for (const text of ['answer', 'question', '\\"truncated\\":true']) expect(result).toContain(text)
  for (const text of ['<!--pi-delivery:', 'off branch', 'hidden', 'binary', 'raw tool', root])
    expect(result).not.toContain(text)
  expect(result.length).toBeLessThan(13_000)
  await expect(read('source', request('other', other))).rejects.toThrow('unavailable')
  for (const error of [
    new Error('Pi RPC request timed out'),
    new Error(
      'Extension command "/registered" cannot be queued. Use prompt() or execute the command when not streaming.'
    )
  ]) {
    await expect(
      scope.queue('/registered', async () => {
        expect(JSON.stringify(await read('source'))).toContain('answer')
        if (error.message.includes('cannot be queued')) scope.clear()
        throw error
      })
    ).rejects.toThrow(error.message)
    if (error.message.includes('cannot be queued'))
      await expect(read('source')).rejects.toThrow('unavailable')
    else expect(JSON.stringify(await read('source'))).toContain('answer')
    await admit()
  }
  const reading = read('source')
  scope.clear()
  await expect(reading).rejects.toThrow('unavailable')
  const next = await admit()
  const source = path.join(root, 'sessions/source.jsonl')
  const duplicate = path.join(root, 'sessions/duplicate.jsonl')
  const unselected = (await fs.readFile(source, 'utf8')).replace('question', 'unselected')
  await fs.writeFile(duplicate, unselected)
  await expect(read('source')).rejects.toThrow('unavailable')
  expect((await sessions.list(true)).filter(({ id }) => id === 'source')).toHaveLength(2)
  await expect(read('source')).rejects.toThrow('unavailable')
  next?.release()
  await expect(scope.prepare(['source'], false, undefined, 'prompt')).rejects.toThrow('unavailable')
  await fs.unlink(duplicate)
  const lateDuplicate = request('target', cwd, async () => {
    await fs.copyFile(source, duplicate)
    return undefined
  })
  const lateGrant = await admit(lateDuplicate)
  await expect(read('source', lateDuplicate)).rejects.toThrow('unavailable')
  lateGrant?.release()
  await fs.unlink(duplicate)
  const selected = await admit()
  const backup = source + '.bak'
  await fs.rename(source, backup)
  await fs.copyFile(backup, source)
  await expect(read('source')).rejects.toThrow('unavailable')
  await fs.unlink(source)
  await fs.rename(backup, source)
  await fs.writeFile(duplicate, unselected)
  await fs.unlink(source)
  expect((await sessions.list(true)).filter(({ id }) => id === 'source')).toHaveLength(1)
  await expect(read('source')).rejects.toThrow('unavailable')
  await fs.rename(duplicate, path.join(other, 'escaped.jsonl'))
  await expect(read('source')).rejects.toThrow('unavailable')
  selected?.release()
  const redirect = path.join(root, 'sessions', 'redirect')
  await fs.symlink(other, redirect, process.platform === 'win32' ? 'junction' : 'dir')
  for (const dir of [other, redirect]) {
    dirs[1] = dir
    expect((await SessionManager.listAll(dir))[0]?.path).toBe(path.join(dir, 'escaped.jsonl'))
    expect((await sessions.list(true)).filter(({ id }) => id === 'source')).toHaveLength(1)
    await expect(scope.prepare(['source'], false, undefined, 'prompt')).rejects.toThrow('unavailable')
  }
})
