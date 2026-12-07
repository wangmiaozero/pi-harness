import { IPC_INVOKE } from '@shared/ipc/channels'
import { promptStudioAdjustSchema, promptStudioGenerateSchema } from '@shared/schemas/prompt'
import { ValidationError } from '../services/errors'
import type { PromptStudioService } from '../services/prompt-studio/prompt-studio-service'
import type { IpcHandleRegistrar } from './trusted-ipc'

/**
 * Prompt Studio IPC. Inputs are validated before they reach the model, so no
 * free-form object (and no credential) can travel to the provider unwrapped.
 */
export function registerPromptStudioRequests(
  ipc: IpcHandleRegistrar,
  wrap: <T>(run: () => Promise<T>) => Promise<unknown>,
  promptStudio: Pick<PromptStudioService, 'generate' | 'adjust'>
) {
  ipc.handle(IPC_INVOKE.promptStudioGenerate, (_event, input: unknown) =>
    wrap(async () => {
      const parsed = promptStudioGenerateSchema.safeParse(input)
      if (!parsed.success) {
        throw new ValidationError('Invalid prompt request', { issues: parsed.error.issues })
      }
      return promptStudio.generate(parsed.data)
    })
  )

  ipc.handle(IPC_INVOKE.promptStudioAdjust, (_event, input: unknown) =>
    wrap(async () => {
      const parsed = promptStudioAdjustSchema.safeParse(input)
      if (!parsed.success) {
        throw new ValidationError('Invalid prompt adjustment request', {
          issues: parsed.error.issues
        })
      }
      return promptStudio.adjust(parsed.data)
    })
  )
}
