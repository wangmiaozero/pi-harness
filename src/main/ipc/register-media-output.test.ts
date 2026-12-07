import { expect, it, vi } from 'vitest'
import { IPC_INVOKE } from '@shared/ipc/channels'
import { registerMediaOutputRequests } from './register-media-output'
import type { IpcHandleRegistrar } from './trusted-ipc'

function handlersOf() {
  const handlers = new Map<string, (_event: unknown, input?: unknown) => Promise<unknown>>()
  const ipc = {
    handle: (channel: string, handler: never) => handlers.set(channel, handler)
  } as IpcHandleRegistrar
  const save = vi.fn(async (input: { scope: string }) => ({
    path: `/media/${input.scope}/a.png`,
    bytes: 3
  }))
  const projects = {
    listProjectRoots: vi.fn(() => ['/projects/a']),
    listRevision: vi.fn(() => 7),
    add: vi.fn(async () => ['/projects/a', '/projects/b']),
    remove: vi.fn(async () => ['/projects/b'])
  }
  registerMediaOutputRequests(ipc, (run) => run(), { save } as never, projects as never)
  return { handlers, save, projects }
}

it('forwards a well-formed save request to the image output service', async () => {
  const { handlers, save } = handlersOf()
  const handler = handlers.get(IPC_INVOKE.mediaSaveImage)!
  await expect(
    handler(null, { scope: 'session', mimeType: 'image/png', base64: 'AAA', name: 'a' })
  ).resolves.toMatchObject({ path: '/media/session/a.png' })
  expect(save).toHaveBeenCalledTimes(1)
})

it('leaves rejection of a malformed request to the output service', async () => {
  const { handlers, save } = handlersOf()
  save.mockRejectedValueOnce(new Error('Invalid image output scope'))
  const handler = handlers.get(IPC_INVOKE.mediaSaveImage)!
  await expect(handler(null, { scope: 'anywhere' })).rejects.toThrow(
    'Invalid image output scope'
  )
})

it('lists the media-only destinations with their own revision', async () => {
  const { handlers, projects } = handlersOf()
  await expect(handlers.get(IPC_INVOKE.mediaListProjects)!(null)).resolves.toEqual({
    roots: ['/projects/a'],
    revision: 7
  })
  expect(projects.listProjectRoots).toHaveBeenCalled()
  expect(projects.listRevision).toHaveBeenCalled()
  await expect(
    handlers.get(IPC_INVOKE.mediaAddProject)!(null, { root: '/projects/b' })
  ).resolves.toEqual(['/projects/a', '/projects/b'])
  expect(projects.add).toHaveBeenCalledWith('/projects/b')
  await expect(
    handlers.get(IPC_INVOKE.mediaRemoveProject)!(null, { root: '/projects/a' })
  ).resolves.toEqual(['/projects/b'])
  expect(projects.remove).toHaveBeenCalledWith('/projects/a')
})

it('passes only the root field on to the media project service', async () => {
  const { handlers, projects } = handlersOf()
  await handlers.get(IPC_INVOKE.mediaAddProject)!(null, { root: '/projects/b', extra: 'x' })
  expect(projects.add).toHaveBeenCalledWith('/projects/b')
})
