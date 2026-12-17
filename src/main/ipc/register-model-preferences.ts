import { z } from 'zod'
import { IPC_INVOKE } from '@shared/ipc/channels'
import type { ModelService } from '../services/model-service'
import type { ProviderService } from '../services/provider-service'
import type { IpcHandleRegistrar } from './trusted-ipc'
import { registerValidatedIpc } from './validated-ipc'

const visibilitySchema = z
  .array(
    z
      .object({
        id: z
          .string()
          .min(3)
          .max(512)
          .regex(/^[^:]+::.+$/),
        enabled: z.boolean().optional(),
        showInImages: z.boolean().optional()
      })
      .strict()
      .refine(({ enabled, showInImages }) => enabled !== undefined || showInImages !== undefined)
  )
  .min(1)
  .max(5000)

export function registerModelPreferences(
  ipc: IpcHandleRegistrar,
  wrap: <T>(run: () => Promise<T>) => Promise<unknown>,
  models: Pick<ModelService, 'setVisibility'>,
  providers: Pick<ProviderService, 'fastMode' | 'setFastMode'>
) {
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.modelSetVisibility,
    [{ schema: visibilitySchema, message: 'Invalid model visibility' }],
    (_event, parsed) => models.setVisibility(parsed)
  )
  registerValidatedIpc(ipc, wrap, IPC_INVOKE.modelFastMode, [], () => providers.fastMode())
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.modelSetFastMode,
    [{ schema: z.boolean(), message: 'Invalid fast mode' }],
    (_event, parsed) => providers.setFastMode(parsed)
  )
}
