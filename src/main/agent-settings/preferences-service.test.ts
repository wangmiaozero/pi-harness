// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { AgentPreferencesService } from './preferences-service'
import { PiConfigService } from '../pi/config-service'
import { FileAccessService } from '../files/file-access-service'
import { JsonStore } from '../services/storage'
import type { AppSettings } from '@shared/ipc/api-types'
import type { BackupService } from '../backup/backup-service'

let temp: string,
  config: PiConfigService,
  service: AgentPreferencesService,
  access: FileAccessService
beforeEach(async () => {
  temp = await fs.mkdtemp(path.join(os.tmpdir(), 'harness-preferences-'))
  const settings = new JsonStore<AppSettings>(path.join(temp, 'app.json'), {
    manualConfigDir: path.join(temp, 'pi')
  } as AppSettings)
  config = new PiConfigService(settings, {
    createBackupForFile: vi.fn(),
    assertNoUnfinishedRestore: vi.fn()
  } as unknown as BackupService)
  access = new FileAccessService()
  service = new AgentPreferencesService(config, access)
})
afterEach(async () => {
  await fs.rm(temp, { force: true, recursive: true })
})

describe('native agent settings', () => {
  it('patches supported AI preferences while keeping native and unknown fields', async () => {
    await fs.mkdir(path.dirname(config.settingsPath()), { recursive: true })
    await fs.writeFile(
      config.settingsPath(),
      JSON.stringify({
        defaultProvider: 'fixture',
        compaction: { enabled: true, futureField: 7 },
        retry: { maxDelayMs: 7000 },
        future: { keep: true }
      })
    )
    const current = await service.ai()
    await service.saveAi({
      ...current,
      defaultThinkingLevel: 'high',
      compactionEnabled: false,
      maxRetries: 5
    })
    const result = JSON.parse(await fs.readFile(config.settingsPath(), 'utf8'))
    expect(result).toMatchObject({
      defaultProvider: 'fixture',
      defaultThinkingLevel: 'high',
      compaction: { enabled: false, futureField: 7 },
      retry: { maxRetries: 5, maxDelayMs: 7000 },
      future: { keep: true }
    })
  })
  it('detects concurrent instruction edits and retains the original recovery copy', async () => {
    const original = await service.instructions({})
    const saved = await service.saveInstructions({
      content: 'Original instructions',
      revision: original.revision
    })
    await service.saveInstructions({ content: 'Changed instructions', revision: saved.revision })
    await expect(
      service.saveInstructions({ content: 'Stale write', revision: saved.revision })
    ).rejects.toThrow('changed')
    expect(await fs.readFile(saved.path, 'utf8')).toBe('Changed instructions')
    expect(await fs.readFile(`${saved.path}.harness-backup`, 'utf8')).toBe('Original instructions')
  })
  it('authorizes project roots and rejects instruction and MCP symlinks', async () => {
    const project = path.join(temp, 'project'),
      outside = path.join(temp, 'outside')
    await fs.mkdir(project)
    await fs.mkdir(outside)
    await expect(service.instructions({ root: project })).rejects.toThrow('outside')
    access.allowRoot(project)
    const doc = await service.instructions({ root: project })
    expect(doc.path).toBe(path.join(await fs.realpath(project), 'AGENTS.md'))
    await fs.writeFile(path.join(outside, 'secret'), 'outside')
    await fs.symlink(path.join(outside, 'secret'), doc.path)
    await expect(service.instructions({ root: project })).rejects.toThrow('Linked')
    await fs.symlink(outside, path.join(project, '.pi'))
    await expect(service.mcp({ root: project })).rejects.toThrow('Linked')
    expect(await fs.readFile(path.join(outside, 'secret'), 'utf8')).toBe('outside')
  })
  it('saves project MCP for the open session when another workspace is active', async () => {
    const active = path.join(temp, 'active')
    const project = path.join(temp, 'project')
    await fs.mkdir(active)
    await fs.mkdir(project)
    access.allowRoot(active)
    access.allowRoot(project)
    access.setWorkspaceFolders([{ resolvedPath: active, readonly: false, exists: true }])
    access.attachSessionLister(async () => [
      {
        path: path.join(project, 'session.jsonl'),
        id: 'session',
        cwd: project,
        name: 'session',
        created: '2026-01-01T00:00:00.000Z',
        modified: '2026-01-01T00:00:00.000Z',
        messageCount: 1,
        firstMessage: 'fixture',
        projectRoot: project
      }
    ])
    const listed = await service.mcp({ root: project })
    const saved = await service.saveMcp({
      root: project,
      id: 'shared-config',
      revision: listed.revision,
      type: 'stdio',
      command: 'fixture-disabled-server',
      args: [],
      enabled: false,
      exposure: 'codemode',
      description: 'Changed project only'
    })
    expect(saved.entries[0]?.description).toBe('Changed project only')
    await expect(access.assertWritable(path.join(project, 'note.txt'))).rejects.toMatchObject({
      code: 'PATH_DENIED'
    })
  })
  it('preserves MCP credentials and advanced settings without exposing them in the inventory', async () => {
    const empty = await service.mcp({})
    const value = {
      future: 4,
      mcpServers: {
        docs: {
          type: 'http',
          url: 'https://example.test/mcp?token=fixture-url-token',
          enabled: false,
          headers: { Authorization: 'Bearer private-fixture', 'X-Env': '${ENV_HEADER}' },
          oauth: { clientSecret: 'private-client' },
          toolExposure: { search: 'direct' },
          futureServer: true
        }
      }
    }
    await fs.writeFile(empty.path, JSON.stringify(value))
    const listed = await service.mcp({})
    expect(JSON.stringify(listed)).not.toContain('private-fixture')
    expect(JSON.stringify(listed)).not.toContain('private-client')
    expect(JSON.stringify(listed)).not.toContain('fixture-url-token')
    expect(listed.entries[0].capability).toMatchObject({
      type: 'mcp',
      status: 'disabled',
      ownership: { scope: 'global' }
    })
    const saved = await service.saveMcp({
      id: 'docs',
      edit: true,
      revision: listed.revision,
      type: 'http',
      url: 'https://example.test/mcp',
      headers: { 'X-New': '${NEW_HEADER}' },
      enabled: true,
      exposure: 'direct'
    })
    const disk = JSON.parse(await fs.readFile(empty.path, 'utf8'))
    expect(disk).toMatchObject({
      future: 4,
      mcpServers: {
        docs: {
          enabled: true,
          url: 'https://example.test/mcp?token=fixture-url-token',
          headers: { Authorization: 'Bearer private-fixture', 'X-New': '${NEW_HEADER}' },
          oauth: { clientSecret: 'private-client' },
          futureServer: true
        }
      }
    })
    expect(disk.mcpServers.docs.headers['X-Env']).toBeUndefined()
    await expect(
      service.changeMcp({ id: 'docs', revision: listed.revision }, () => undefined)
    ).rejects.toThrow('changed')
    const removed = await service.changeMcp(
      { id: 'docs', revision: saved.revision },
      () => undefined
    )
    expect(removed.entries).toEqual([])
    expect(JSON.parse(await fs.readFile(empty.path, 'utf8')).future).toBe(4)
  })
  it('serializes concurrent MCP mutations and refuses the stale writer', async () => {
    const empty = await service.mcp({})
    const results = await Promise.allSettled(
      ['one', 'two'].map((id) =>
        service.saveMcp({
          id,
          revision: empty.revision,
          type: 'stdio',
          command: 'node',
          args: ['fixture.mjs'],
          enabled: false,
          exposure: 'codemode'
        })
      )
    )
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1)
    const entries = (await service.mcp({})).entries
    expect(entries).toHaveLength(1)
    expect(['one', 'two']).toContain(entries[0].id)
  })
  it('refuses invalid native MCP data without overwriting it', async () => {
    const empty = await service.mcp({})
    await fs.writeFile(empty.path, '{broken')
    await expect(service.mcp({})).rejects.toThrow('invalid')
    expect(await fs.readFile(empty.path, 'utf8')).toBe('{broken')
  })
})

describe('MCP import and attribution', () => {
  const server = {
    id: 'memory',
    command: 'fixture-not-executed',
    type: 'stdio' as const,
    exposure: 'codemode' as const,
    enabled: false
  }
  function restart() {
    return new AgentPreferencesService(
      config,
      access,
      new JsonStore(path.join(temp, 'origins.json'), {})
    )
  }
  it('keeps legacy names unknown, attributes explicit installs and detects external changes after restart', async () => {
    service = restart()
    const { path: file } = await service.mcp({})
    const raw = JSON.stringify({
      mcpServers: {
        memory: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-memory'] }
      }
    })
    await fs.writeFile(file, raw)
    const before = await service.mcp({})
    expect(before.entries[0].source).toBe('unknown')
    expect(await fs.readFile(file, 'utf8')).toBe(raw)
    const saved = await service.saveMcp({ ...server, id: 'local', revision: before.revision })
    const toggled = await service.changeMcp({ id: 'local', revision: saved.revision }, (old) => ({
      ...old,
      enabled: true
    }))
    expect(toggled.entries[1].source).toBe('custom')
    const installed = await service.saveMcp(
      { ...server, id: 'official', revision: toggled.revision },
      'official'
    )
    await service.saveMcp({ ...server, id: 'reg', revision: installed.revision }, 'market')
    const reopened = await restart().mcp({})
    expect(reopened.entries.map((e) => e.source)).toEqual([
      'unknown',
      'custom',
      'official',
      'market'
    ])
    expect(await fs.readFile(file, 'utf8')).not.toContain('source')
    const data = JSON.parse(await fs.readFile(file, 'utf8'))
    data.mcpServers.official.command = 'replaced'
    await fs.writeFile(file, JSON.stringify(data))
    expect((await restart().mcp({})).entries[2].source).toBe('unknown')
    expect(await fs.readFile(path.join(temp, 'origins.json'), 'utf8')).not.toContain(server.command)
  })
  it('applies a single revision to all entries and never partially replaces or silently edits', async () => {
    service = restart()
    const original = await service.saveMcp({
      ...server,
      revision: (await service.mcp({})).revision
    })
    const previous = await fs.readFile(original.path, 'utf8')
    const add = { server: { ...server, id: 'new-server' }, replace: false }
    const existing = { server: { ...server, command: 'replacement' }, replace: false }
    const revision = original.revision
    for (const conflict of [
      existing,
      add,
      { server: { ...server, id: 'new_server' }, replace: false }
    ]) {
      await expect(service.importMcp({ revision, entries: [add, conflict] })).rejects.toThrow(
        'conflict'
      )
      expect(await fs.readFile(original.path, 'utf8')).toBe(previous)
    }
    await expect(service.saveMcp({ ...server, revision })).rejects.toThrow('conflict')
    const result = await service.importMcp({
      revision,
      entries: [add, { ...existing, replace: true }]
    })
    expect(result.entries.map((e) => e.source)).toEqual(['external', 'external'])
    expect(result.entries[0].command).toBe('replacement')
    await expect(service.importMcp({ revision, entries: [add] })).rejects.toThrow('changed')
    expect(await fs.readFile(original.path + '.harness-backup', 'utf8')).toBe(previous)
  })
  it('keeps existing argument secrets opaque when editing a description', async () => {
    const { path: file } = await service.mcp({})
    const args = ['--api-key', 'private-fixture', '--read-only']
    await fs.writeFile(
      file,
      JSON.stringify({ mcpServers: { memory: { command: server.command, args } } })
    )
    const listed = await service.mcp({})
    expect(JSON.stringify(listed)).not.toContain('private-fixture')
    const input = {
      ...server,
      edit: true as const,
      revision: listed.revision,
      args: listed.entries[0].args,
      description: 'Updated'
    }
    await expect(service.saveMcp({ ...input, command: 'other' })).rejects.toThrow('protected')
    await service.saveMcp(input)
    expect(JSON.parse(await fs.readFile(file, 'utf8')).mcpServers.memory).toMatchObject({
      description: 'Updated',
      args
    })
  })
  it('rejects transfer of hidden credentials when the destination changes', async () => {
    const { path: file } = await service.mcp({})
    const data = JSON.stringify({
      mcpServers: {
        docs: { url: 'https://server.test/mcp', headers: { Authorization: 'Bearer private' } }
      }
    })
    await fs.writeFile(file, data)
    const { revision } = await service.mcp({})
    await expect(
      service.saveMcp({
        edit: true,
        revision,
        id: 'docs',
        type: 'http',
        url: 'https://other.test/mcp',
        enabled: false,
        exposure: 'hidden'
      })
    ).rejects.toThrow('protected')
    expect(await fs.readFile(file, 'utf8')).toBe(data)
  })
})
