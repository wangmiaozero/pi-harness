// @vitest-environment node
import { mkdir, mkdtemp, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it, vi } from 'vitest'
import * as titles from '@shared/workspace/session-title'
import { listSessionMetadata } from './session-metadata'

it('matches Pi metadata through the last entry while bounding title input and skipping named sessions', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'pi-session-index-'))
  const summarize = vi.spyOn(titles, 'summarizeSessionTitle')
  try {
    vi.stubEnv('PI_CODING_AGENT_DIR', root)
    const sdk = await import('@earendil-works/pi-coding-agent')
    const dir = path.join(root, 'sessions', 'project')
    await mkdir(dir, { recursive: true })
    const timestamp = '2026-10-13T00:00:00Z'
    const parent = path.join(dir, 'parent.jsonl')
    const header = { type: 'session', id: 'parent', cwd: root, timestamp }
    const messages = [
      {
        type: 'message',
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: 'x'.repeat(100_000) }],
          timestamp: 1
        }
      },
      {
        type: 'message',
        timestamp,
        message: {
          role: 'user',
          content: [
            { type: 'image', data: 'AA==' },
            { type: 'text', text: 'Fix' },
            { type: 'text', text: 'files' }
          ]
        }
      },
      {
        type: 'message',
        message: { role: 'toolResult', content: 'ignored', timestamp: Date.parse(timestamp) + 5000 }
      },
      { type: 'session_info', name: 'Original' }
    ]
    const lines = (entries: unknown[]) => entries.map((entry) => JSON.stringify(entry)).join('\r\n')
    await writeFile(
      parent,
      lines([header, ...messages, { type: 'session_info', name: ' Manual ' }])
    )
    await writeFile(
      path.join(dir, 'child.jsonl'),
      lines([
        { ...header, id: 'child', parentSession: parent },
        ...messages,
        { type: 'session_info', name: '' }
      ]) + '\n{partial'
    )
    await writeFile(path.join(dir, 'invalid.jsonl'), 'malformed')
    const expected = await sdk.SessionManager.listAll(dir)
    const result = await listSessionMetadata(sdk)
    expect(result).toHaveLength(2)
    for (const { allMessagesText, ...session } of expected) {
      const actual = result.find((item) => item.id === session.id)
      expect(actual).toMatchObject(session)
      expect(actual).not.toHaveProperty('allMessagesText')
      expect(allMessagesText.length).toBeGreaterThan(titles.SESSION_TITLE_INPUT_LIMIT)
    }
    expect(summarize).toHaveBeenCalledOnce()
    expect(summarize.mock.calls[0][0][1].length).toBeLessThanOrEqual(
      titles.SESSION_TITLE_INPUT_LIMIT
    )
    expect(result.find((item) => item.id === 'child')?.suggestedTitle).toBe('Fix files')
  } finally {
    summarize.mockRestore()
    vi.unstubAllEnvs()
    await rm(root, { recursive: true, force: true })
  }
})

it('keeps Pi discovery order on tied timestamps and reads legacy times and header-only sessions', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'pi-session-order-'))
  try {
    vi.stubEnv('PI_CODING_AGENT_DIR', root)
    const sdk = await import('@earendil-works/pi-coding-agent')
    expect(sdk.getAgentDir()).toBe(root)
    const sessions = path.join(root, 'sessions')
    for (const folder of ['a', 'b']) await mkdir(path.join(sessions, folder), { recursive: true })
    const directories = await readdir(sessions, { withFileTypes: true })
    const timestamp = '2026-10-13T00:00:00Z'
    const mtime = new Date('2026-10-10T00:00:00Z')
    async function add(
      index: number,
      id: string,
      file: string,
      time: unknown,
      ...entries: unknown[]
    ) {
      const target = path.join(sessions, directories[index].name, file + '.jsonl')
      const header = { type: 'session', id, timestamp: time }
      await writeFile(target, [header, ...entries].map((item) => JSON.stringify(item)).join('\n'))
      await utimes(target, mtime, mtime)
    }
    // Even when the first discovered file finishes last, equal names, activity and
    // mtimes in different directories must retain the order returned by Pi.
    await add(0, 'first', 'equal', timestamp, { type: 'custom', data: 'x'.repeat(512 * 1024) })
    await add(1, 'second', 'equal', timestamp)
    await add(1, 'name-tie', 'zzz', timestamp)
    await add(1, 'numeric-entry', 'activity', timestamp, {
      type: 'message',
      timestamp: Date.parse(timestamp) + 60000,
      message: { role: 'user', content: 'Some activity' }
    })
    await add(1, 'numeric-header', 'numeric', Date.parse(timestamp))
    await add(0, 'old', 'old', 'bad date')
    await add(0, 'missing', 'missing', undefined, {
      type: 'message',
      timestamp,
      message: { role: 'assistant', content: [] }
    })
    const expected = await sdk.SessionManager.listAll()
    const actual = await listSessionMetadata(sdk)
    expect(actual.map((s) => s.id)).toEqual(expected.map((s) => s.id))
    for (const { allMessagesText: _, created, ...native } of expected) {
      const session = actual.find((item) => item.id === native.id)!
      expect(session).toMatchObject(native)
      expect(session.created).toEqual(
        Number.isFinite(created.getTime()) ? created : (await stat(native.path)).mtime
      )
    }
  } finally {
    vi.unstubAllEnvs()
    await rm(root, { recursive: true, force: true })
  }
})

it('isolates bad parent references and matches Pi for malformed messages beyond the title prefix', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'pi-session-edge-'))
  try {
    vi.stubEnv('PI_CODING_AGENT_DIR', root)
    const sdk = await import('@earendil-works/pi-coding-agent')
    const dir = path.join(root, 'sessions', 'project')
    await mkdir(dir, { recursive: true })
    const header = { type: 'session', id: 'valid', timestamp: '2026-10-13T00:00:00Z' }
    await writeFile(
      path.join(dir, 'valid.jsonl'),
      JSON.stringify({ ...header, parentSession: { invalid: true } })
    )
    const messages = [
      { ...header, id: 'bad' },
      { type: 'message', message: { role: 'user', content: 'x'.repeat(40000) } },
      { type: 'message', message: { role: 'assistant', content: null } }
    ]
    await writeFile(
      path.join(dir, 'bad.jsonl'),
      messages.map((item) => JSON.stringify(item)).join('\n')
    )
    const native = await sdk.SessionManager.listAll(dir)
    const result = await listSessionMetadata(sdk)
    expect(result.map((item) => item.id)).toEqual(native.map((item) => item.id))
    expect(result[0].parentSessionPath).toBeUndefined()
  } finally {
    vi.unstubAllEnvs()
    await rm(root, { recursive: true, force: true })
  }
})

it('preserves complete first user text and keeps expanded skill instructions out of titles', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'pi-session-skill-'))
  try {
    const sdk = await import('@earendil-works/pi-coding-agent')
    const dir = path.join(root, 'sessions', 'project')
    await mkdir(dir, { recursive: true })
    const text =
      '<skill name="notes" location="/tmp/notes">\nFix internal instructions\n' +
      'x'.repeat(40_000) +
      '\n</skill>\n\nMy request'
    const entries = [
      { type: 'session', id: 'skill', timestamp: '2026-10-13T00:00:00Z' },
      {
        type: 'message',
        message: { role: 'user', content: [{ type: 'image' }, { type: 'text', text }] }
      }
    ]
    await writeFile(
      path.join(dir, 'skill.jsonl'),
      entries.map((item) => JSON.stringify(item)).join('\n')
    )
    const [session] = await listSessionMetadata({
      getAgentDir: () => root,
      parseSessionEntries: sdk.parseSessionEntries
    })
    expect(session.firstMessage).toBe(text)
    expect(session.suggestedTitle).toBe('@notes My request')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
