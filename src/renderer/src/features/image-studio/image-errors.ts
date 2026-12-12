import { i18n } from '@renderer/i18n'
import { getErrorMessage } from '@renderer/composables/useApi'

interface ImageErrorDetails {
  imageError?: string
  modelId?: string
  status?: number
  detail?: string
}

export function imageErrorMessage(failure: unknown, modelId: string): string {
  const details = (failure as { details?: ImageErrorDetails })?.details
  const key = 'imageOptions.' + details?.imageError
  if (!details?.imageError || !i18n.global.te(key)) return getErrorMessage(failure)
  return i18n.global.t(key, {
    model: details.modelId ?? modelId,
    status: details.status ?? '',
    detail: details.detail ?? ''
  })
}
