import { BrowserWindow, dialog } from 'electron'
import { IPC_INVOKE } from '@shared/ipc/channels'
import {
  universalQuerySchema,
  universalReadSchema,
  universalMapSchema,
  universalIdSchema,
  universalWatchSchema,
  universalProviderInputSchema,
  handoffInputSchema
} from '@shared/universal/schema'
import { noArgsSchema } from '@shared/schemas/ipc'
import { sessionIdSchema } from '@shared/schemas/workspace'
import { ValidationError } from '../services/errors'
import type { UniversalSessionService } from '../universal/service'
import type { UniversalHandoffService } from '../universal/handoff'
import type { FileAccessService } from '../files/file-access-service'
import { UniversalProjectService } from '../universal/project'
import type { IpcHandleRegistrar } from './trusted-ipc'
import { registerValidatedIpc } from './validated-ipc'

export function registerUniversalIpc(
  ipc: IpcHandleRegistrar,
  wrapRequest: <T>(fn: () => Promise<T>) => Promise<unknown>,
  history: UniversalSessionService,
  handoff: UniversalHandoffService,
  access: FileAccessService
): void {
  const projects = new UniversalProjectService(history, access)
  const invalidHistoryRequest = 'Invalid history request.'
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.universalOrigin,
    [{ schema: sessionIdSchema, message: invalidHistoryRequest }],
    (_e, id) => handoff.origin(id)
  )
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.universalList,
    [
      {
        preprocess: (input) => {
          const parsed = universalQuerySchema.safeParse(input ?? {})
          if (!parsed.success) throw new ValidationError(invalidHistoryRequest)
          return parsed.data
        }
      }
    ],
    (_e, query) => history.list(query)
  )
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.universalRead,
    [{ schema: universalReadSchema, message: invalidHistoryRequest }],
    (_e, input) => history.read(input)
  )
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.universalSources,
    [{ args: noArgsSchema, message: invalidHistoryRequest }],
    () => history.sources()
  )
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.universalSync,
    [{ args: noArgsSchema, message: invalidHistoryRequest }],
    () => history.sync()
  )
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.universalCancel,
    [{ args: noArgsSchema, message: invalidHistoryRequest }],
    () => history.cancelSync()
  )
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.universalStatus,
    [{ args: noArgsSchema, message: invalidHistoryRequest }],
    () => history.status()
  )
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.universalWatch,
    [{ schema: universalWatchSchema, message: invalidHistoryRequest }],
    (_e, input) => history.setWatch(input.enabled)
  )
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.universalClear,
    [{ args: noArgsSchema, message: invalidHistoryRequest }],
    () => history.clear()
  )
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.universalForget,
    [{ schema: universalIdSchema, message: invalidHistoryRequest }],
    (_e, input) => history.forget(input.id)
  )
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.universalAddSource,
    [{ schema: universalProviderInputSchema, message: invalidHistoryRequest }],
    async (event, input) => {
      const win = BrowserWindow.fromWebContents(event.sender)
      const options = { properties: ['openDirectory'] as Array<'openDirectory'> }
      const result = win
        ? await dialog.showOpenDialog(win, options)
        : await dialog.showOpenDialog(options)
      return result.canceled || !result.filePaths[0]
        ? null
        : history.addSource(input.provider, result.filePaths[0])
    }
  )
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.universalMap,
    [{ schema: universalMapSchema, message: invalidHistoryRequest }],
    (_e, input) => projects.map(input.id, input.workspacePath, input.workspaceRoots)
  )
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.universalResolveProject,
    [{ schema: universalIdSchema, message: invalidHistoryRequest }],
    (_e, input) => projects.resolve(input.id)
  )
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.universalPreview,
    [{ schema: handoffInputSchema, message: invalidHistoryRequest }],
    (_e, input) => handoff.preview(input.id, input.instruction)
  )
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.universalContinue,
    [{ schema: universalIdSchema, message: invalidHistoryRequest }],
    (_e, input) => handoff.continue(input.id)
  )
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.universalOrganize,
    [{ schema: universalIdSchema, message: invalidHistoryRequest }],
    (_e, input) => handoff.organize(input.id)
  )
}
