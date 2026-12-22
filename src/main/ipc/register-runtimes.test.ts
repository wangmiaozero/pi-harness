import { describe, expect, it, vi } from 'vitest'
import type { IpcMainInvokeEvent } from 'electron'
import { dialog } from 'electron'
import type { ZodType } from 'zod'
import { IPC_INVOKE } from '@shared/ipc/channels'
import { runtimeMaintenanceSchema, runtimeSwitchSchema } from '@shared/runtime/schema'
import { noArgsSchema } from '@shared/schemas/ipc'
import { SecurityError, ValidationError } from '../services/errors'
import { registerRuntimesIpc, type RuntimesIpcIo } from './register-runtimes'
import type { IpcHandleRegistrar } from './trusted-ipc'

// Single file-level mock: only the late-binding default-dialog test touches
// `dialog`; every other test injects its `io` ports explicitly.
vi.mock('electron', () => ({ dialog: { showOpenDialog: vi.fn() } }))

const RUNTIME_CHANNELS = [
  IPC_INVOKE.runtimeDiagnostics,
  IPC_INVOKE.runtimeSwitch,
  IPC_INVOKE.runtimeVerify,
  IPC_INVOKE.runtimeUpdate,
  IPC_INVOKE.runtimeRollback,
  IPC_INVOKE.runtimeCheckUpdates,
  IPC_INVOKE.runtimePick
]

function fixture(io?: RuntimesIpcIo) {
  const handlers = new Map<
    string,
    (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>
  >()
  const ipc = {
    handle: (channel: string, handler: unknown) =>
      handlers.set(
        channel,
        handler as (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>
      )
  } as IpcHandleRegistrar
  const runtimes = {
    diagnostics: vi.fn(),
    configuration: vi.fn(),
    switchRuntime: vi.fn(),
    verify: vi.fn(),
    checkUpdates: vi.fn()
  }
  const environment = { maintainRuntime: vi.fn() }
  registerRuntimesIpc(ipc, async (run) => run(), runtimes as never, environment as never, io)
  const invoke = (channel: string, ...input: unknown[]) =>
    handlers.get(channel)!({} as IpcMainInvokeEvent, ...input)
  return { handlers, runtimes, environment, invoke }
}

function parseIssues(schema: ZodType<unknown>, input: unknown): unknown[] {
  const result = schema.safeParse(input)
  if (result.success) throw new Error('fixture expected the schema to reject this input')
  return result.error.issues
}

async function expectInvalid(promise: Promise<unknown>, prefix: string, issues: unknown[]) {
  const error = await promise.then(
    () => {
      throw new Error('fixture expected the handler to reject')
    },
    (rejected: unknown) => rejected
  )
  expect(error).toBeInstanceOf(ValidationError)
  expect((error as ValidationError).message.startsWith(prefix)).toBe(true)
  expect((error as ValidationError).details).toEqual({ issues })
}

describe('register-runtimes IPC', () => {
  it('registers exactly the seven runtime channels with isolated grant state', async () => {
    const granted = fixture({
      showOpenDialog: async () => ({ canceled: false, filePaths: ['/link/exe'] }),
      realpath: async () => '/real/exe'
    })
    expect([...granted.handlers.keys()].sort()).toEqual([...RUNTIME_CHANNELS].sort())
    await expect(granted.invoke(IPC_INVOKE.runtimePick, { kind: 'pi' })).resolves.toBe('/real/exe')

    const fresh = fixture({ realpath: async () => '/real/exe' })
    fresh.runtimes.configuration.mockResolvedValue({
      pi: { source: 'bundled' },
      node: { source: 'bundled' }
    })
    await expect(
      fresh.invoke(IPC_INVOKE.runtimeSwitch, {
        kind: 'pi',
        selection: { source: 'custom', customPath: '/link/exe' }
      })
    ).rejects.toThrow(SecurityError)
    expect(fresh.runtimes.switchRuntime).not.toHaveBeenCalled()
  })

  it.each([
    [IPC_INVOKE.runtimeDiagnostics, 'diagnostics'],
    [IPC_INVOKE.runtimeCheckUpdates, 'checkUpdates']
  ] as const)(
    '%s passes through no-argument calls and rejects surplus arguments',
    async (channel, service) => {
      const { runtimes, invoke } = fixture()
      runtimes[service].mockResolvedValue('report')
      await expect(invoke(channel)).resolves.toBe('report')
      expect(runtimes[service]).toHaveBeenCalledOnce()
      expect(runtimes[service]).toHaveBeenCalledWith()

      await expectInvalid(
        invoke(channel, undefined),
        'Invalid runtime request',
        parseIssues(noArgsSchema, [undefined])
      )
      await expectInvalid(
        invoke(channel, 'surplus'),
        'Invalid runtime request',
        parseIssues(noArgsSchema, ['surplus'])
      )
      expect(runtimes[service]).toHaveBeenCalledOnce()
    }
  )

  it.each([IPC_INVOKE.runtimeVerify] as const)(
    '%s forwards the parsed kind to runtimes.verify',
    async (channel) => {
      const { runtimes, environment, invoke } = fixture()
      runtimes.verify.mockResolvedValue('verified')
      await expect(invoke(channel, { kind: 'node' })).resolves.toBe('verified')
      expect(runtimes.verify).toHaveBeenCalledWith('node')
      expect(environment.maintainRuntime).not.toHaveBeenCalled()
    }
  )

  it.each([IPC_INVOKE.runtimeUpdate, IPC_INVOKE.runtimeRollback] as const)(
    '%s forwards the parsed kind to environment.maintainRuntime',
    async (channel) => {
      const { runtimes, environment, invoke } = fixture()
      environment.maintainRuntime.mockResolvedValue('maintained')
      const operation = channel === IPC_INVOKE.runtimeUpdate ? 'update' : 'rollback'
      await expect(invoke(channel, { kind: 'pi' })).resolves.toBe('maintained')
      expect(environment.maintainRuntime).toHaveBeenCalledWith('pi', operation)
      expect(runtimes.verify).not.toHaveBeenCalled()
    }
  )

  it.each([
    IPC_INVOKE.runtimeVerify,
    IPC_INVOKE.runtimeUpdate,
    IPC_INVOKE.runtimeRollback,
    IPC_INVOKE.runtimePick
  ] as const)(
    '%s rejects an invalid kind with issues and without calling services',
    async (channel) => {
      const { runtimes, environment, invoke } = fixture()
      await expectInvalid(
        invoke(channel, { kind: 'nope' }),
        'Invalid runtime request',
        parseIssues(runtimeMaintenanceSchema, { kind: 'nope' })
      )
      expect(runtimes.verify).not.toHaveBeenCalled()
      expect(environment.maintainRuntime).not.toHaveBeenCalled()
    }
  )

  it.each([
    ['pi', 'Choose Pi executable'],
    ['node', 'Choose Node.js executable']
  ] as const)('runtimePick opens the file dialog with the %s title', async (kind, title) => {
    const showOpenDialog = vi.fn(async () => ({ canceled: true, filePaths: [] }))
    const { invoke } = fixture({ showOpenDialog })
    await expect(invoke(IPC_INVOKE.runtimePick, { kind })).resolves.toBe(null)
    expect(showOpenDialog).toHaveBeenCalledWith({ title, properties: ['openFile'] })
  })

  it('runtimePick records the granted real path and a canceled pick leaves it intact', async () => {
    const showOpenDialog = vi
      .fn()
      .mockResolvedValueOnce({ canceled: false, filePaths: ['/link/exe'] })
      .mockResolvedValueOnce({ canceled: true, filePaths: [] })
    const { runtimes, environment, invoke } = fixture({
      showOpenDialog,
      realpath: async () => '/real/exe',
      invalidatePiCache: vi.fn()
    })
    runtimes.switchRuntime.mockResolvedValue('switched')
    await expect(invoke(IPC_INVOKE.runtimePick, { kind: 'pi' })).resolves.toBe('/real/exe')

    await expect(invoke(IPC_INVOKE.runtimePick, { kind: 'pi' })).resolves.toBe(null)

    runtimes.configuration.mockResolvedValue({
      pi: { source: 'bundled' },
      node: { source: 'bundled' }
    })
    await expect(
      invoke(IPC_INVOKE.runtimeSwitch, {
        kind: 'pi',
        selection: { source: 'custom', customPath: '/link/exe' }
      })
    ).resolves.toBe('switched')
    await expect(
      invoke(IPC_INVOKE.runtimeSwitch, {
        kind: 'pi',
        selection: { source: 'custom', customPath: '/link/exe' }
      })
    ).resolves.toBe('switched')
    expect(runtimes.switchRuntime).toHaveBeenCalledTimes(2)
    expect(environment.maintainRuntime).not.toHaveBeenCalled()
  })

  it('runtimePick wraps realpath failures without writing a grant', async () => {
    const realpath = vi
      .fn(async (filePath: string) => filePath)
      .mockRejectedValueOnce(new Error('ENOENT: broken link'))
    const invalidatePiCache = vi.fn()
    const { runtimes, invoke } = fixture({
      showOpenDialog: async () => ({ canceled: false, filePaths: ['/link/broken'] }),
      realpath,
      invalidatePiCache
    })
    await expect(invoke(IPC_INVOKE.runtimePick, { kind: 'node' })).rejects.toThrow(
      'ENOENT: broken link'
    )
    expect(realpath).toHaveBeenCalledWith('/link/broken')

    runtimes.configuration.mockResolvedValue({
      pi: { source: 'bundled' },
      node: { source: 'bundled' }
    })
    // realpath now resolves, so only a wrongly granted raw pick path could
    // slip through the gate; the switch must still be rejected.
    await expect(
      invoke(IPC_INVOKE.runtimeSwitch, {
        kind: 'node',
        selection: { source: 'custom', customPath: '/link/broken' }
      })
    ).rejects.toThrow(
      'Choose the executable with the file picker before applying a custom runtime'
    )
    expect(runtimes.switchRuntime).not.toHaveBeenCalled()
    expect(invalidatePiCache).not.toHaveBeenCalled()
  })

  it('resolves the default showOpenDialog at call time so replacements take effect', async () => {
    const { invoke } = fixture({ realpath: async (filePath) => filePath })
    const mockedDialog = dialog as unknown as { showOpenDialog: unknown }
    const first = vi.fn(async () => ({ canceled: true, filePaths: [] }))
    mockedDialog.showOpenDialog = first
    await expect(invoke(IPC_INVOKE.runtimePick, { kind: 'pi' })).resolves.toBe(null)
    expect(first).toHaveBeenCalledWith({ title: 'Choose Pi executable', properties: ['openFile'] })

    const second = vi.fn(async () => ({ canceled: true, filePaths: [] }))
    mockedDialog.showOpenDialog = second
    await expect(invoke(IPC_INVOKE.runtimePick, { kind: 'pi' })).resolves.toBe(null)
    expect(second).toHaveBeenCalledOnce()
    expect(first).toHaveBeenCalledOnce()
  })

  it('runtimeSwitch applies a managed source directly and invalidates the Pi cache', async () => {
    const invalidatePiCache = vi.fn()
    const { runtimes, invoke } = fixture({ invalidatePiCache })
    runtimes.switchRuntime.mockResolvedValue('switched')
    await expect(
      invoke(IPC_INVOKE.runtimeSwitch, { kind: 'node', selection: { source: 'bundled' } })
    ).resolves.toBe('switched')
    expect(runtimes.switchRuntime).toHaveBeenCalledWith('node', { source: 'bundled' })
    expect(runtimes.configuration).not.toHaveBeenCalled()
    expect(invalidatePiCache).toHaveBeenCalledOnce()
  })

  it('runtimeSwitch rejects an unpicked custom path and skips the service and cache', async () => {
    const invalidatePiCache = vi.fn()
    const { runtimes, invoke } = fixture({
      realpath: async (filePath) => (filePath === '/saved/exe' ? '/real/saved' : '/real/target'),
      invalidatePiCache
    })
    runtimes.configuration.mockResolvedValue({
      pi: { source: 'custom', customPath: '/saved/exe' },
      node: { source: 'bundled' }
    })
    await expect(
      invoke(IPC_INVOKE.runtimeSwitch, {
        kind: 'pi',
        selection: { source: 'custom', customPath: '/target/exe' }
      })
    ).rejects.toThrow(
      'Choose the executable with the file picker before applying a custom runtime'
    )
    expect(runtimes.switchRuntime).not.toHaveBeenCalled()
    expect(invalidatePiCache).not.toHaveBeenCalled()
  })

  it('runtimeSwitch rejects when the custom path cannot be resolved by realpath', async () => {
    const invalidatePiCache = vi.fn()
    const { runtimes, invoke } = fixture({
      realpath: async (filePath) => {
        if (filePath === '/saved/exe') return '/real/saved'
        throw new Error('ENOENT')
      },
      invalidatePiCache
    })
    runtimes.configuration.mockResolvedValue({
      pi: { source: 'custom', customPath: '/saved/exe' },
      node: { source: 'bundled' }
    })
    await expect(
      invoke(IPC_INVOKE.runtimeSwitch, {
        kind: 'pi',
        selection: { source: 'custom', customPath: '/vanished/exe' }
      })
    ).rejects.toThrow(SecurityError)
    expect(runtimes.switchRuntime).not.toHaveBeenCalled()
    expect(invalidatePiCache).not.toHaveBeenCalled()
  })

  it('runtimeSwitch allows a custom path matching the saved realpath without a grant', async () => {
    const invalidatePiCache = vi.fn()
    const { runtimes, invoke } = fixture({
      realpath: async () => '/real/saved',
      invalidatePiCache
    })
    runtimes.configuration.mockResolvedValue({
      pi: { source: 'custom', customPath: '/saved/exe' },
      node: { source: 'bundled' }
    })
    runtimes.switchRuntime.mockResolvedValue('switched')
    await expect(
      invoke(IPC_INVOKE.runtimeSwitch, {
        kind: 'pi',
        selection: { source: 'custom', customPath: '/symlink/exe' }
      })
    ).resolves.toBe('switched')
    expect(runtimes.switchRuntime).toHaveBeenCalledWith('pi', {
      source: 'custom',
      customPath: '/symlink/exe'
    })
    expect(invalidatePiCache).toHaveBeenCalledOnce()
  })

  it('runtimeSwitch does not share grants across kinds', async () => {
    const { runtimes, invoke } = fixture({
      showOpenDialog: async () => ({ canceled: false, filePaths: ['/link/node'] }),
      realpath: async () => '/real/node'
    })
    await expect(invoke(IPC_INVOKE.runtimePick, { kind: 'node' })).resolves.toBe('/real/node')

    runtimes.configuration.mockResolvedValue({
      pi: { source: 'bundled' },
      node: { source: 'bundled' }
    })
    await expect(
      invoke(IPC_INVOKE.runtimeSwitch, {
        kind: 'pi',
        selection: { source: 'custom', customPath: '/link/node' }
      })
    ).rejects.toThrow(SecurityError)
    expect(runtimes.switchRuntime).not.toHaveBeenCalled()
  })

  it('runtimeSwitch rejects an invalid selection with issues', async () => {
    const { runtimes, invoke } = fixture()
    const invalid = { kind: 'pi', selection: { source: 'sneaky' } }
    await expectInvalid(
      invoke(IPC_INVOKE.runtimeSwitch, invalid),
      'Invalid runtime selection',
      parseIssues(runtimeSwitchSchema, invalid)
    )
    expect(runtimes.switchRuntime).not.toHaveBeenCalled()
  })

  it('runtimeSwitch skips cache invalidation when the service rejects', async () => {
    const invalidatePiCache = vi.fn()
    const { runtimes, invoke } = fixture({ invalidatePiCache })
    runtimes.switchRuntime.mockRejectedValue(new Error('switch failed'))
    await expect(
      invoke(IPC_INVOKE.runtimeSwitch, { kind: 'pi', selection: { source: 'system' } })
    ).rejects.toThrow('switch failed')
    expect(invalidatePiCache).not.toHaveBeenCalled()
  })
})
