import { i18n } from '@renderer/i18n'
import { getErrorMessage } from '@renderer/composables/useApi'
import {
  IMAGE_ERROR_MESSAGE_KEYS,
  type ImageErrorDetails
} from '@shared/workspace/image-error-codes'

export function imageErrorMessage(failure: unknown, modelId: string): string {
  const details = (failure as { details?: ImageErrorDetails })?.details
  const key = details?.imageError ? IMAGE_ERROR_MESSAGE_KEYS[details.imageError] : undefined
  if (!key || !i18n.global.te(key)) return getErrorMessage(failure)
  return i18n.global.t(key, {
    model: details?.modelId ?? modelId,
    status: details?.status ?? '',
    detail: details?.detail ?? '',
    limit: details?.limit ?? '',
    maxMb: details?.maxMb ?? ''
  })
}
