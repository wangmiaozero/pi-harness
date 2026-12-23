import fs from 'node:fs/promises'
import { dialog, type OpenDialogOptions } from 'electron'
import type { ZodType } from 'zod'
import { IPC_INVOKE } from '@shared/ipc/channels'
import {
  runtimeMaintenanceSchema,
  runtimeSwitchSchema,
  type RuntimeKind
} from '@shared/runtime/schema'
import { noArgsSchema } from '@shared/schemas/ipc'
import type { EnvironmentManager } from '../environment/environment-manager'
import { SecurityError, ValidationError } from '../services/errors'
import { piProcess } from '../process/pi-process'
import type { RuntimeManager } from '../runtime/runtime-manager'
import type { IpcHandleRegistrar } from './trusted-ipc'
import { registerValidatedIpc } from './validated-ipc'

/**
 * Injectable side-effect ports for the runtime channels. Every port defaults
 * to its production implementation.
 */
export interface RuntimesIpcIo {
  showOpenDialog?: (
    options: OpenDialogOptions
  ) => Promise<{ canceled: boolean; filePaths: string[] }>
  realpath?: (filePath: string) => Promise<string>
  invalidatePiCache?: () => void
}

function withIssues<T>(schema: ZodType<T>, message: string) {
  return (input: unknown): T => {
    const parsed = schema.safeParse(input)
    if (!parsed.success) throw new ValidationError(message, { issues: parsed.error.issues })
    return parsed.data
  }
}

/**
 * Register the seven `runtime*` channels. The picker-grant state lives inside
 * this call, so every registration owns an isolated `runtimePathGrants` map.
 */
export function registerRuntimesIpc(
  ipc: IpcHandleRegistrar,
  wrap: <T>(run: () => Promise<T>) => Promise<unknown>,
  runtimes: Pick<
    RuntimeManager,
    'diagnostics' | 'configuration' | 'switchRuntime' | 'verify' | 'checkUpdates'
  >,
  environment: Pick<EnvironmentManager, 'maintainRuntime'>,
  io?: RuntimesIpcIo
): void {
  const runtimePathGrants = new Map<string, string>()
  // Resolve Electron side effects at call time (late binding) so E2E stubs
  // that swap dialog.showOpenDialog after launch keep working.
  const ioDeps = {
    showOpenDialog:
      io?.showOpenDialog ?? ((options: OpenDialogOptions) => dialog.showOpenDialog(options)),
    realpath: io?.realpath ?? ((filePath: string) => fs.realpath(filePath)),
    invalidatePiCache: io?.invalidatePiCache ?? (() => piProcess.invalidateCache())
  }

  ipc.handle(IPC_INVOKE.runtimeDiagnostics, (_event, ...input) =>
    wrap(async () => {
      withIssues(noArgsSchema, 'Invalid runtime request')(input)
      return runtimes.diagnostics()
    })
  )
  ipc.handle(IPC_INVOKE.runtimeCheckUpdates, (_event, ...input) =>
    wrap(async () => {
      withIssues(noArgsSchema, 'Invalid runtime request')(input)
      return runtimes.checkUpdates()
    })
  )
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.runtimeSwitch,
    [{ preprocess: withIssues(runtimeSwitchSchema, 'Invalid runtime selection') }],
    async (_event, { kind, selection }) => {
      if (selection.source === 'custom') {
        const current = (await runtimes.configuration())[kind]
        const selectedPath = await ioDeps.realpath(selection.customPath!).catch(() => null)
        const savedPath =
          current.source === 'custom' && current.customPath
            ? await ioDeps.realpath(current.customPath).catch(() => null)
            : null
        if (
          !selectedPath ||
          (selectedPath !== savedPath && runtimePathGrants.get(kind) !== selectedPath)
        ) {
          throw new SecurityError(
            'Choose the executable with the file picker before applying a custom runtime'
          )
        }
      }
      const result = await runtimes.switchRuntime(kind, selection)
      ioDeps.invalidatePiCache()
      return result
    }
  )
  for (const [channel, action] of [
    [IPC_INVOKE.runtimeVerify, (kind: RuntimeKind) => runtimes.verify(kind)],
    [IPC_INVOKE.runtimeUpdate, (kind: RuntimeKind) => environment.maintainRuntime(kind, 'update')],
    [
      IPC_INVOKE.runtimeRollback,
      (kind: RuntimeKind) => environment.maintainRuntime(kind, 'rollback')
    ]
  ] as const satisfies ReadonlyArray<
    readonly [string, (kind: RuntimeKind) => Promise<unknown>]
  >) {
    registerValidatedIpc(
      ipc,
      wrap,
      channel,
      [{ preprocess: withIssues(runtimeMaintenanceSchema, 'Invalid runtime request') }],
      (_event, { kind }) => action(kind)
    )
  }
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.runtimePick,
    [{ preprocess: withIssues(runtimeMaintenanceSchema, 'Invalid runtime request') }],
    async (_event, { kind }) => {
      const result = await ioDeps.showOpenDialog({
        title: kind === 'pi' ? 'Choose Pi executable' : 'Choose Node.js executable',
        properties: ['openFile']
      })
      if (result.canceled || !result.filePaths[0]) return null
      const selectedPath = await ioDeps.realpath(result.filePaths[0])
      runtimePathGrants.set(kind, selectedPath)
      return selectedPath
    }
  )
}
