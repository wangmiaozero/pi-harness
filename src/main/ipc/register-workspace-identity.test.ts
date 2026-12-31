import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { IPC_INVOKE } from '@shared/ipc/channels'
import { registerWorkspaceIpc, type WorkspaceServices } from './register-workspace'
import { createTrustedIpcMain, type IpcHandleRegistrar } from './trusted-ipc'

vi.mock('electron', () => ({ BrowserWindow: {}, Menu: {}, dialog: {} }))

it('validates stash and amend requests before dispatching Git actions', async () => {
  const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()
  const action = vi.fn()
  const sender = { isDestroyed: () => false, mainFrame: {} }
  const event = { sender, senderFrame: sender.mainFrame }
  const trusted = createTrustedIpcMain(
    {
      handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) =>
        handlers.set(channel, handler)
    } as unknown as IpcHandleRegistrar,
    () => ({ isDestroyed: () => false, webContents: sender }) as unknown as Electron.BrowserWindow,
    () => 'rejected'
  )
  registerWorkspaceIpc(trusted, async (fn) => ({ ok: true, data: await fn() }), {
    git: { action }
  } as unknown as WorkspaceServices)
  const invoke = handlers.get(IPC_INVOKE.gitAction)!
  const file = { cwd: '/project', action: 'stash-file', filePath: '/project/-[a] b' }
  expect(await invoke({ ...event, senderFrame: {} }, file)).toBe('rejected')
  const amend = {
    cwd: '/repo',
    action: 'amend-commit',
    expectedHead: 'a'.repeat(40),
    message: 'ok'
  }
  expect(await invoke({ ...event, senderFrame: {} }, amend)).toBe('rejected')
  for (const invalid of [
    { ...file, action: 'stash' },
    { cwd: file.cwd, action: 'stash', target: 'old' },
    { ...file, filePath: '' },
    { ...file, filePath: '../other' },
    { ...file, target: 'old' },
    { ...amend, expectedHead: undefined },
    { ...amend, expectedHead: 'b'.repeat(7) },
    { ...amend, expectedHead: 'z'.repeat(40) },
    { ...amend, message: '   ' },
    { ...amend, message: 'a'.repeat(20_001) },
    { cwd: '/repo', action: 'stash', message: 'a'.repeat(501) }
  ])
    await expect(invoke(event, invalid)).rejects.toThrow('Invalid git action request')
  expect(action).not.toHaveBeenCalled()
  await invoke(event, file)
  expect(action.mock.calls).toEqual([[file]])
  for (const size of [501, 20_000]) {
    const request = { ...amend, message: 'a'.repeat(size) }
    await invoke(event, request)
    expect(action).toHaveBeenCalledWith(request)
  }
})

it('loads the live leaf, including the root, and falls back to the persisted path offline', async () => {
  const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()
  const get = vi.fn(async () => null)
  const getSessionLeaf = vi
    .fn<() => Promise<string | null | undefined>>()
    .mockResolvedValueOnce('active-entry')
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error('Runtime stopped'))
  registerWorkspaceIpc(
    {
      handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) =>
        handlers.set(channel, handler)
    } as unknown as IpcHandleRegistrar,
    async (fn) => ({ ok: true, data: await fn() }),
    { agent: { getSessionLeaf }, sessions: { get } } as unknown as WorkspaceServices
  )
  const read = handlers.get(IPC_INVOKE.sessionGet)!
  for (let check = 0; check < 4; check++) await read(null, 'fixture-session')
  expect(get.mock.calls).toEqual([
    ['fixture-session', 'active-entry'],
    ['fixture-session', null],
    ['fixture-session'],
    ['fixture-session']
  ])
})

it('only permits validated slash command invocations through dedicated handlers', async () => {
  const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()
  const catalog = [{ name: 'fixture', source: 'extension' }]
  const command = vi.fn(async (_id: string, input: Record<string, unknown>) =>
    input.type === 'list_slash_commands' ? catalog : undefined
  )
  registerWorkspaceIpc(
    {
      handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) =>
        handlers.set(channel, handler)
    } as unknown as IpcHandleRegistrar,
    async (fn) => ({ ok: true, data: await fn() }),
    { agent: { command } } as unknown as WorkspaceServices
  )

  const list = handlers.get(IPC_INVOKE.agentListSlashCommands)!
  const run = handlers.get(IPC_INVOKE.agentRunSlashCommand)!
  const generic = handlers.get(IPC_INVOKE.agentCommand)!
  const request = { sessionId: 'fixture-session', name: 'fixture', args: 'one two\nthree' }
  await expect(list(null, '')).rejects.toThrow()
  for (const invalid of [
    { ...request, sessionId: '' },
    { ...request, name: 'desktop-bridge' },
    { ...request, name: '../fixture' },
    { ...request, args: 'bad\0arguments' },
    { ...request, args: 'x'.repeat(32_001) },
    { ...request, cwd: '/untrusted' }
  ]) {
    await expect(run(null, invalid)).rejects.toThrow()
  }
  for (const type of ['list_slash_commands', 'run_slash_command']) {
    await expect(generic(null, { ...request, type })).rejects.toThrow('Invalid command')
  }
  expect(command).not.toHaveBeenCalled()
  await expect(list(null, request.sessionId)).resolves.toEqual({ ok: true, data: catalog })
  await expect(run(null, request)).resolves.toEqual({ ok: true, data: undefined })
  expect(command.mock.calls).toEqual([
    [request.sessionId, { type: 'list_slash_commands' }],
    [request.sessionId, { type: 'run_slash_command', name: request.name, args: request.args }]
  ])
})

it('resolves only valid file path inputs through the file service', async () => {
  const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()
  const resolveFile = vi.fn(async (_path: string) => '/project/file.txt')
  registerWorkspaceIpc(
    {
      handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) =>
        handlers.set(channel, handler)
    } as unknown as IpcHandleRegistrar,
    async (fn) => ({ ok: true, data: await fn() }),
    { files: { resolveFile } } as unknown as WorkspaceServices
  )
  const resolve = handlers.get(IPC_INVOKE.filesResolve)!
  for (const malformed of [null, '', '/bad\0path', { path: '/project/file.txt' }]) {
    await expect(resolve(null, malformed)).rejects.toThrow('Invalid path')
  }
  expect(resolveFile).not.toHaveBeenCalled()
  await expect(resolve(null, '/alias/file.txt')).resolves.toEqual({
    ok: true,
    data: '/project/file.txt'
  })
  expect(resolveFile).toHaveBeenCalledExactlyOnceWith('/alias/file.txt')
})

describe('managed workspace identity IPC', () => {
  it('routes only a new chat and passes the physical provider to the agent runtime', async () => {
    const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()
    const input = { id: 'chatgpt-account-493957de-923a-4681-b5b6-d8de350c293a', modelId: 'gpt-5' }
    const start = vi.fn(async (_input: { cwd?: string; provider?: string; modelId?: string }) => ({
      sessionId: 'session',
      cwd: '/managed/default'
    }))
    const assertAllowed = vi.fn(async (_cwd: string) => {})
    const routeDefault = vi.fn(async (_input: { id: string; modelId: string }) => ({
      provider: 'allowed-backup',
      modelId: 'gpt-5'
    }))
    registerWorkspaceIpc(
      {
        handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) =>
          handlers.set(channel, handler)
      } as unknown as IpcHandleRegistrar,
      async (fn) => ({ ok: true, data: await fn() }),
      { access: { assertAllowed }, agent: { start } } as unknown as WorkspaceServices,
      { routeDefault, isRoutingOnly: async () => false }
    )
    const dispatch = handlers.get(IPC_INVOKE.agentStart)!
    const request = { cwd: '/managed/default', chatGptDefault: input }
    await expect(dispatch(null, { ...request, sessionId: 'old-session' })).rejects.toThrow(
      'Invalid start'
    )
    await expect(dispatch(null, { ...request, provider: 'different-provider' })).rejects.toThrow(
      'Invalid start'
    )
    await expect(
      dispatch(null, { ...request, chatGptDefault: { ...input, endpoint: 'http://localhost' } })
    ).rejects.toThrow('Invalid start')
    expect(routeDefault).not.toHaveBeenCalled()
    expect(start).not.toHaveBeenCalled()
    await dispatch(null, request)
    expect(routeDefault).toHaveBeenCalledExactlyOnceWith(input)
    expect(start).toHaveBeenCalledExactlyOnceWith({
      cwd: request.cwd,
      provider: 'allowed-backup',
      modelId: 'gpt-5'
    })
  })

  it('creates chats in the managed default workspace without accepting a renderer path', async () => {
    const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()
    const folders = [
      { id: 'managed-folder', resolvedPath: '/managed/default', role: 'main', readonly: false }
    ]
    const createEmpty = vi.fn(async () => ({ id: 'new-session' }))
    const bindSession = vi.fn()
    const ensureDefaultWorkspace = vi.fn(async () => ({ id: 'default', folders }))
    registerWorkspaceIpc(
      {
        handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) =>
          handlers.set(channel, handler)
      } as unknown as IpcHandleRegistrar,
      async (fn) => ({ ok: true, data: await fn() }),
      {
        sessions: { createEmpty },
        workspaceState: { ensureDefaultWorkspace, bindSession }
      } as unknown as WorkspaceServices
    )
    const create = handlers.get(IPC_INVOKE.sessionCreate)!
    await expect(create({})).resolves.toEqual({ ok: true, data: { id: 'new-session' } })
    expect(createEmpty).toHaveBeenCalledWith('/managed/default')
    expect(bindSession).toHaveBeenCalledWith(
      'new-session',
      expect.objectContaining({
        workspaceId: 'default',
        mainFolderId: 'managed-folder',
        folders: [{ id: 'managed-folder', path: '/managed/default', role: 'main', readonly: false }]
      })
    )
    await expect(create({}, { cwd: '/untrusted/path' })).rejects.toThrow()
    expect(createEmpty).toHaveBeenCalledTimes(1)
  })
  it('returns only Main-owned identities and rejects unexpected renderer input', async () => {
    const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()
    const getDefaultWorkspaceRoots = vi.fn(async () => ['/managed/workspaces/default'])
    registerWorkspaceIpc(
      {
        handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) =>
          handlers.set(channel, handler)
      } as unknown as IpcHandleRegistrar,
      async (fn) => ({ ok: true, data: await fn() }),
      { workspaceState: { getDefaultWorkspaceRoots } } as unknown as WorkspaceServices
    )
    const getRoots = handlers.get(IPC_INVOKE.workspaceGetDefaultRoots)!
    await expect(getRoots({})).resolves.toEqual({
      ok: true,
      data: ['/managed/workspaces/default']
    })
    await expect(getRoots({}, { roots: ['/arbitrary/default'] })).rejects.toThrow(
      'Invalid workspace identity request'
    )
    expect(getDefaultWorkspaceRoots).toHaveBeenCalledOnce()
  })
})

it('reports only missing folders among roots the app already knows', async () => {
  const base = await mkdtemp(path.join(tmpdir(), 'pi-harness-missing-roots-'))
  try {
    const present = path.join(base, 'present')
    const deleted = path.join(base, 'deleted')
    const file = path.join(base, 'file.txt')
    const unknown = path.join(tmpdir(), 'pi-harness-not-a-known-root')
    await mkdir(present)
    await writeFile(file, 'not a folder')
    const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()
    const assertAllowed = vi.fn(async (target: string) => {
      if (!target.startsWith(base)) throw new Error('outside')
      return target
    })
    registerWorkspaceIpc(
      {
        handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) =>
          handlers.set(channel, handler)
      } as unknown as IpcHandleRegistrar,
      async (fn) => ({ ok: true, data: await fn() }),
      { access: { assertAllowed } } as unknown as WorkspaceServices
    )
    const check = handlers.get(IPC_INVOKE.workspaceMissingRoots)!
    for (const invalid of [
      null,
      { roots: 'not-a-list' },
      { roots: [''] },
      { roots: ['/bad\0path'] },
      { roots: Array.from({ length: 501 }, (_, index) => `/root-${index}`) }
    ]) {
      await expect(check(null, invalid)).rejects.toThrow('Invalid roots')
    }
    expect(assertAllowed).not.toHaveBeenCalled()

    await expect(
      check(null, { roots: [present, deleted, deleted, file, unknown] })
    ).resolves.toEqual({ ok: true, data: [deleted, file] })
    expect(assertAllowed.mock.calls.map(([target]) => target)).toEqual([
      present,
      deleted,
      file,
      unknown
    ])
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

it('scopes mention search and prompt references to the runtime working directory', async () => {
  const cwd = await realpath(await mkdtemp(path.join(tmpdir(), 'pi-harness-mention-ipc-')))
  try {
    await writeFile(path.join(cwd, 'file.txt'), 'fixture')
    const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()
    const prompt = vi.fn<WorkspaceServices['agent']['prompt']>(async () => undefined)
    registerWorkspaceIpc(
      {
        handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) =>
          handlers.set(channel, handler)
      } as unknown as IpcHandleRegistrar,
      async (fn) => ({ ok: true, data: await fn() }),
      {
        agent: { getSessionCwd: () => cwd, prompt },
        access: { assertAllowed: realpath },
        sessions: { list: async () => [] },
        git: { status: async () => null }
      } as unknown as WorkspaceServices
    )
    const search = handlers.get(IPC_INVOKE.workspaceSearchMentions)!
    const send = handlers.get(IPC_INVOKE.agentPrompt)!
    const sessionId = 'fixture-session'
    await expect(search(null, { cwd, sessionId, query: '', extra: true })).rejects.toThrow(
      'Invalid project reference search'
    )
    await expect(search(null, { cwd: path.dirname(cwd), sessionId, query: '' })).rejects.toThrow(
      'does not match'
    )
    await expect(search(null, { cwd, sessionId, query: 'file' })).resolves.toEqual({
      ok: true,
      data: [{ kind: 'file', path: 'file.txt', group: 'project' }]
    })
    const projectReferences = { cwd, items: [{ kind: 'file', path: 'file.txt' }] }
    for (const relative of ['../file.txt', '/file.txt', 'C:\\file.txt']) {
      await expect(
        send(null, {
          sessionId,
          message: 'Check',
          projectReferences: { cwd, items: [{ kind: 'file', path: relative }] }
        })
      ).rejects.toThrow('Invalid prompt')
    }
    expect(prompt).not.toHaveBeenCalled()
    await send(null, { sessionId, message: '/skill:review Check @file.txt', projectReferences })
    expect(prompt).toHaveBeenCalledExactlyOnceWith(
      sessionId,
      '/skill:review Check @file.txt\n\nProject references (relative to the working directory):\n- File: "file.txt"',
      { images: undefined, streamingBehavior: undefined }
    )
    prompt.mockClear()
    const source = { kind: 'session', sessionId: 'source' }
    const mixed = [source, ...projectReferences.items, { kind: 'directory', path: '.' }]
    const submit = (items: unknown[], message = 'Check', extra = {}) =>
      send(null, { sessionId, message, projectReferences: { cwd, items }, ...extra })
    for (const item of [
      { ...source, path: 'file.txt' },
      { ...source, title: 'secret' },
      { ...source, sessionId: '../source' },
      { ...source, sessionId }
    ]) await expect(submit([source, item])).rejects.toThrow()
    await expect(submit(mixed)).rejects.toThrow()
    const full = [source, ...Array(15).fill(projectReferences.items[0])]
    await expect(submit([...full, source])).rejects.toThrow('Invalid prompt')
    await expect(submit([source], 'a'.repeat(200_000))).rejects.toThrow('too long')
    expect(prompt).not.toHaveBeenCalled()
    for (const sessionId of ['.a', 'a.', '-bad', 'bad_'])
      await expect(submit([{ ...source, sessionId }])).rejects.toThrow()
    await submit([source], 'Check', { streamingBehavior: 'steer' })
    await submit(full)
    await submit([source, source])
    for (const [, text, options] of prompt.mock.calls) {
      expect(text.match(/read_work_session/g)).toHaveLength(1)
      expect(text).toContain('Session: "source"')
      expect(text).not.toContain(cwd)
      expect(options?.sessionReferenceIds).toEqual(['source'])
    }
    await submit([{ ...source, sessionId: 'release.v2' }])
    expect(prompt.mock.calls.at(-1)?.[2]?.sessionReferenceIds).toEqual(['release.v2'])
    await send(null, { sessionId, message: '@"Shared history"' })
    expect(prompt.mock.calls.at(-1)?.[2]?.sessionReferenceIds).toBeUndefined()
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})

it('returns only persisted readable sessions belonging to the project, distinguished by ID and time', async () => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'pi-harness-session-mentions-')))
  try {
    const cwd = path.join(base, 'main')
    const worktree = path.join(base, 'worktree')
    const other = path.join(base, 'other')
    const history = path.join(base, 'sessions')
    await Promise.all([cwd, worktree, other, history].map((dir) => mkdir(dir)))
    await symlink(other, path.join(history, 'redirect'), 'junction')
    await writeFile(path.join(cwd, 'keep.txt'), 'fixture')
    const validId = 'a'.repeat(128)
    const candidates = [
      ['one', cwd, cwd],
      ['two', worktree, cwd],
      ['current', cwd, cwd],
      ['elsewhere', other, other],
      ['missing', cwd, cwd],
      ['unknown', cwd, ''],
      ['stale-project', other, cwd],
      ['stale-id', cwd, cwd],
      ['outside-log', cwd, cwd, base],
      ['escaped-log', cwd, cwd, path.join(history, 'redirect')],
      ['duplicate', cwd, cwd],
      ['duplicate', worktree, cwd],
      ['cross-duplicate', cwd, cwd],
      ['cross-duplicate', other, other],
      ['a'.repeat(129), cwd, cwd],
      [validId, cwd, cwd]
    ].map(([id, dir, projectRoot, logRoot = history], index) => ({
      id,
      cwd: dir,
      projectRoot,
      projectKey: projectRoot,
      name: 'Shared title',
      modified: new Date(Date.UTC(2026, 11, 20 + index)).toISOString(),
      path: path.join(logRoot, index + '-session.jsonl')
    }))
    for (const { id, cwd, path } of candidates) {
      if (id === 'missing') continue
      const header = { type: 'session', id: id === 'stale-id' ? 'wrong' : id, cwd }
      await writeFile(path, JSON.stringify(header) + '\n')
    }
    const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()
    registerWorkspaceIpc(
      {
        handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) =>
          handlers.set(channel, handler)
      } as unknown as IpcHandleRegistrar,
      async (fn) => ({ ok: true, data: await fn() }),
      {
        agent: { getSessionCwd: (id: string) => (id === 'current' ? cwd : undefined) },
        access: { assertAllowed: realpath },
        git: { status: async () => null },
        sessions: {
          list: async () => candidates,
          sessionsRoot: () => history,
          resolvePath: async (id: string) => candidates.find((entry) => entry.id === id)?.path
        },
        worktrees: {
          resolveProject: async (dir: string) => ({ projectRoot: dir === worktree ? cwd : dir })
        }
      } as unknown as WorkspaceServices
    )
    const search = handlers.get(IPC_INVOKE.workspaceSearchMentions)!
    const request = { cwd, sessionId: 'current', query: 'shared' }
    const data = [candidates.at(-1)!, candidates[1], candidates[0]].map(
      ({ id, name, modified }) => ({
        kind: 'session',
        sessionId: id,
        title: name,
        modified,
        group: 'sessions'
      })
    )
    await expect.soft(search(null, request)).resolves.toEqual({ ok: true, data })
    await expect(search(null, { ...request, cwd: other })).rejects.toThrow('does not match')
    for (const sessionId of ['outside-log', 'escaped-log', 'stale-id', 'missing']) {
      await expect.soft(search(null, { ...request, sessionId })).rejects.toThrow('unavailable')
    }
    await expect(search(null, { cwd, sessionId: 'one', query: 'keep' })).resolves.toEqual({
      ok: true,
      data: [{ kind: 'file', path: 'keep.txt', group: 'project' }]
    })
    const draft = (await search(null, { cwd, query: 'shared' })) as { data: typeof data }
    expect(draft.data.map(({ sessionId }) => sessionId)).toEqual([validId, 'current', 'two', 'one'])
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

it('only accepts typed question replies from the current primary frame', async () => {
  const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()
  const askUser = {
    submit: vi.fn(() => true),
    snapshot: vi.fn(() => ({ revision: 0, requests: [] }))
  }
  const sender = { isDestroyed: () => false, mainFrame: {} }
  const event = { sender, senderFrame: sender.mainFrame }
  const ipc = createTrustedIpcMain(
    {
      handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) =>
        handlers.set(channel, handler)
    } as unknown as IpcHandleRegistrar,
    () => ({ isDestroyed: () => false, webContents: sender }) as unknown as Electron.BrowserWindow,
    () => 'rejected'
  )
  registerWorkspaceIpc(ipc, async (fn) => ({ ok: true, data: await fn() }), {
    askUser
  } as unknown as WorkspaceServices)
  const submit = handlers.get(IPC_INVOKE.askUserSubmit)!
  const snapshot = handlers.get(IPC_INVOKE.askUserPending)!
  const answer = {
    requestId: 'ccddc713-c9ba-41bc-9bb1-3241f775f928',
    sessionId: 'session',
    agentId: 'agent',
    runId: 'run',
    toolCallId: 'call',
    answers: [{ questionId: 'q1', selectedOptionIds: ['a'], skipped: false }]
  }
  expect(await submit({ ...event, senderFrame: {} }, answer)).toBe('rejected')
  expect(await snapshot({ ...event, sender: {} })).toBe('rejected')
  await expect(submit(event, { ...answer, secret: 'never-echo' })).rejects.toThrow(
    /^Invalid question response$/
  )
  await expect(submit(event, answer, {})).rejects.toThrow('Invalid question response')
  await expect(snapshot(event, 1)).rejects.toThrow('Unexpected question arguments')
  expect(askUser.submit).not.toHaveBeenCalled()
  expect(askUser.snapshot).not.toHaveBeenCalled()
  expect(await submit(event, answer)).toEqual({ ok: true, data: true })
  expect(await snapshot(event)).toEqual({ ok: true, data: { revision: 0, requests: [] } })
})
