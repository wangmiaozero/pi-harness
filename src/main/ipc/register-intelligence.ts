import { dialog } from 'electron'
import fs from 'node:fs/promises'
import { z } from 'zod'
import { IPC_INVOKE } from '@shared/ipc/channels'
import {
  analysisRequestSchema,
  architectureMapRequestSchema,
  intelligenceRequestSchema,
  moduleQuerySchema,
  relativeSourceSchema
} from '@shared/intelligence/schema'
import type { IpcHandleRegistrar } from './trusted-ipc'
import type { ProjectIntelligenceService } from '../intelligence/service'
import { atomicWriteText } from '../services/storage'
import { ArchitectureViewer, viewerInputSchema } from '../intelligence/viewer'
import { registerValidatedIpc } from './validated-ipc'

export function registerIntelligenceIpc(
  ipc: IpcHandleRegistrar,
  wrapRequest: <T>(fn: () => Promise<T>) => Promise<unknown>,
  service: ProjectIntelligenceService,
  viewer: ArchitectureViewer
): void {
  const reject = 'Invalid architecture request.'
  const rootSchema = z.object({ root: z.string().min(1).max(4096) }).strict()
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.intelligenceViewer,
    [{ schema: viewerInputSchema, message: reject }],
    (_e, input) => viewer.show(input)
  )
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.intelligenceAnalyze,
    [{ schema: analysisRequestSchema, message: reject }],
    (_e, input) => service.analyze(input)
  )
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.intelligenceMap,
    [{ schema: architectureMapRequestSchema, message: reject }],
    (_e, input) => service.map(input)
  )
  for (const [channel, action] of [
    [IPC_INVOKE.intelligenceStatus, 'status'],
    [IPC_INVOKE.intelligenceCancel, 'cancel'],
    [IPC_INVOKE.intelligenceHistory, 'history'],
    [IPC_INVOKE.intelligenceClear, 'clear']
  ] as const)
    registerValidatedIpc(
      ipc,
      wrapRequest,
      channel,
      [{ schema: rootSchema, message: reject }],
      (_e, input) => service[action](input.root)
    )
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.intelligenceSnapshot,
    [{ schema: intelligenceRequestSchema, message: reject }],
    (_e, r) => service.snapshot(r.root, r.snapshotId)
  )
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.intelligenceQuery,
    [
      {
        schema: rootSchema.extend({ query: moduleQuerySchema }),
        message: reject
      }
    ],
    (_e, r) =>
      service.query(r.root, r.query.moduleId ? 'get_module_details' : 'search_project_modules', r.query)
  )
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.intelligenceSource,
    [
      {
        schema: rootSchema.extend({
          snapshotId: z.string().uuid(),
          moduleId: z.string().max(100),
          path: relativeSourceSchema
        }),
        message: reject
      }
    ],
    (_e, r) => service.source(r.root, r.snapshotId, r.moduleId, r.path)
  )
  registerValidatedIpc(
    ipc,
    wrapRequest,
    IPC_INVOKE.intelligenceExport,
    [
      {
        schema: rootSchema.extend({
          snapshotId: z.string().uuid(),
          format: z.enum(['html', 'json', 'png']),
          viewerUrl: viewerInputSchema.shape.url.unwrap().optional()
        }),
        message: reject
      }
    ],
    async (_e, r) => {
      if (r.viewerUrl) await service.viewArtifact(r.root, r.snapshotId, r.viewerUrl)
      const artifact =
        r.format === 'png'
          ? await viewer.capture(
              r.viewerUrl ?? (await service.snapshot(r.root, r.snapshotId))?.viewerUrl ?? ''
            )
          : r.format === 'html' && r.viewerUrl
            ? await service.viewArtifact(r.root, r.snapshotId, r.viewerUrl)
            : await service.artifact(r.root, r.snapshotId, r.format)
      const result = await dialog.showSaveDialog({
        defaultPath: `architecture.${r.format}`,
        filters: [{ name: r.format.toUpperCase(), extensions: [r.format] }]
      })
      if (result.canceled || !result.filePath) return false
      if (typeof artifact === 'string') await atomicWriteText(result.filePath, artifact)
      else await fs.writeFile(result.filePath, artifact)
      return true
    }
  )
}
