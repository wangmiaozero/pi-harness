/**
 * Shared contract for image failure codes that reach the renderer.
 *
 * Every code is translated under the `imageOptions.<code>` message key. Main,
 * the renderer seam and the i18n parity test all read this module, so renaming
 * a code or adding one without a translation fails at compile time or in tests.
 */

export const IMAGE_ERROR_CODES = {
  connection: 'connection',
  missingKey: 'missingKey',
  noEdit: 'noEdit',
  wrongMode: 'wrongMode',
  truncated: 'truncated',
  invalidSvg: 'invalidSvg',
  svgFailed: 'svgFailed',
  optimizeFailed: 'optimizeFailed',
  longPrompt: 'longPrompt',
  size: 'size',
  noImage: 'noImage',
  tooLarge: 'tooLarge',
  filtered: 'filtered',
  timeout: 'timeout',
  provider: 'provider',
  imagesNotArray: 'imagesNotArray',
  tooManyImages: 'tooManyImages',
  notAnImage: 'notAnImage',
  invalidImageData: 'invalidImageData',
  modelUnsupported: 'modelUnsupported'
} as const

export type ImageErrorCode = (typeof IMAGE_ERROR_CODES)[keyof typeof IMAGE_ERROR_CODES]

/** Every known image error code, in declaration order. */
export const IMAGE_ERROR_CODE_LIST: readonly ImageErrorCode[] = Object.values(IMAGE_ERROR_CODES)

export type ImageErrorMessageKey = `imageOptions.${ImageErrorCode}`

/** Resolved message key for each code; the `imageOptions.<code>` convention lives here, not at call sites. */
export const IMAGE_ERROR_MESSAGE_KEYS = {
  connection: 'imageOptions.connection',
  missingKey: 'imageOptions.missingKey',
  noEdit: 'imageOptions.noEdit',
  wrongMode: 'imageOptions.wrongMode',
  truncated: 'imageOptions.truncated',
  invalidSvg: 'imageOptions.invalidSvg',
  svgFailed: 'imageOptions.svgFailed',
  optimizeFailed: 'imageOptions.optimizeFailed',
  longPrompt: 'imageOptions.longPrompt',
  size: 'imageOptions.size',
  noImage: 'imageOptions.noImage',
  tooLarge: 'imageOptions.tooLarge',
  filtered: 'imageOptions.filtered',
  timeout: 'imageOptions.timeout',
  provider: 'imageOptions.provider',
  imagesNotArray: 'imageOptions.imagesNotArray',
  tooManyImages: 'imageOptions.tooManyImages',
  notAnImage: 'imageOptions.notAnImage',
  invalidImageData: 'imageOptions.invalidImageData',
  modelUnsupported: 'imageOptions.modelUnsupported'
} as const satisfies Record<ImageErrorCode, ImageErrorMessageKey>

export type ImageErrorParam = 'modelId' | 'status' | 'detail' | 'limit' | 'maxMb'

/**
 * Message parameters each code consumes. `{model}` falls back to the request's
 * model id when `modelId` is absent, so every code may render a model name.
 */
export const IMAGE_ERROR_CODE_PARAMS = {
  connection: ['modelId'],
  missingKey: ['modelId'],
  noEdit: [],
  wrongMode: [],
  truncated: [],
  invalidSvg: [],
  svgFailed: [],
  optimizeFailed: [],
  longPrompt: [],
  size: [],
  noImage: [],
  tooLarge: [],
  filtered: [],
  timeout: [],
  provider: ['modelId', 'status', 'detail'],
  imagesNotArray: [],
  tooManyImages: ['limit'],
  notAnImage: [],
  invalidImageData: ['maxMb'],
  modelUnsupported: ['modelId']
} as const satisfies Record<ImageErrorCode, readonly ImageErrorParam[]>

/** Structured `details` payload carried by image failures across IPC. */
export interface ImageErrorDetails {
  imageError?: ImageErrorCode
  modelId?: string
  status?: number
  detail?: string
  /** Attachment-count limit for `tooManyImages`. */
  limit?: number
  /** Size limit in megabytes for `invalidImageData`. */
  maxMb?: number
}
