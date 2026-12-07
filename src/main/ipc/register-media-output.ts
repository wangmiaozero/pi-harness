import { IPC_INVOKE } from '@shared/ipc/channels'
import type { ImageOutputService } from '../services/media/image-output-service'
import type { MediaProjectService } from '../services/media/media-project-service'
import type { IpcHandleRegistrar } from './trusted-ipc'

/**
 * Saving a generated image never accepts a filesystem path: the renderer picks
 * a scope (`session` / `project`) and Main resolves the destination against
 * the media settings or a project folder it already knows.
 *
 * Media projects are a separate list from Home's imported projects. Adding one
 * only records a folder the native picker already granted; Main validates the
 * grant before it becomes a write destination.
 */
export function registerMediaOutputRequests(
  ipc: IpcHandleRegistrar,
  wrap: <T>(run: () => Promise<T>) => Promise<unknown>,
  images: Pick<ImageOutputService, 'save'>,
  projects: Pick<MediaProjectService, 'listProjectRoots' | 'peekHomeRevision' | 'add' | 'remove'>
) {
  ipc.handle(IPC_INVOKE.mediaSaveImage, (_event, input: unknown) =>
    wrap(() => images.save(input))
  )
  // The revision changes when Home imports a project, so the media panel can
  // tell a changed destination list from an unchanged one.
  ipc.handle(IPC_INVOKE.mediaListProjects, () =>
    wrap(async () => ({
      roots: projects.listProjectRoots(),
      revision: projects.peekHomeRevision()
    }))
  )
  ipc.handle(IPC_INVOKE.mediaAddProject, (_event, input: unknown) =>
    wrap(() => projects.add(readRoot(input)))
  )
  ipc.handle(IPC_INVOKE.mediaRemoveProject, (_event, input: unknown) =>
    wrap(() => projects.remove(readRoot(input)))
  )
}

function readRoot(input: unknown): unknown {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined
  return (input as { root?: unknown }).root
}
