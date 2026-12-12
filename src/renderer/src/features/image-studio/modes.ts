import type { ImageModelSize } from '@shared/models/image-model'

/** Creative presets use the selected image model. Only SVG changes the request route. */
export const IMAGE_MODES = [
  'image',
  'phone',
  'desktop',
  'avatar',
  'poster',
  'product',
  'svg',
  'customMode'
] as const
export type ImageStudioMode = (typeof IMAGE_MODES)[number]
type Preset = Exclude<ImageStudioMode, 'image' | 'svg' | 'customMode'>

export const CUSTOM_RATIOS = ['auto', '1:1', '3:2', '2:3', '16:9', '9:16'] as const
export interface CustomImageMode {
  name: string
  instructions: string
  ratio: (typeof CUSTOM_RATIOS)[number]
}

const customModeKey = 'pi-harness.image-studio.custom-mode.v1'

export function readCustomMode(): CustomImageMode | null {
  try {
    const saved = JSON.parse(localStorage.getItem(customModeKey) ?? 'null')
    if (
      typeof saved?.name === 'string' &&
      saved.name.length <= 40 &&
      typeof saved.instructions === 'string' &&
      saved.instructions.length <= 2000 &&
      CUSTOM_RATIOS.includes(saved.ratio) &&
      (saved.instructions.trim() || saved.ratio !== 'auto')
    )
      return { name: saved.name, instructions: saved.instructions, ratio: saved.ratio }
  } catch {
    // A missing or damaged local preference must not block the image studio.
  }
  return null
}

export function writeCustomMode(mode: CustomImageMode) {
  localStorage.setItem(customModeKey, JSON.stringify(mode))
}

const sizes: Record<Preset, readonly ImageModelSize[]> = {
  phone: ['864x1536', '1440x2560', '1024x1536'],
  desktop: ['1536x864', '2560x1440', '1536x1024'],
  avatar: ['1024x1024', '2048x2048'],
  poster: ['1024x1536', '1440x2560', '864x1536'],
  product: ['1024x1024', '2048x2048']
}

export function suggestedSize(
  mode: ImageStudioMode,
  supported: readonly ImageModelSize[],
  custom?: CustomImageMode | null
) {
  if (mode === 'customMode') {
    if (!custom || custom.ratio === 'auto') return undefined
    const [x, y] = custom.ratio.split(':').map(Number) as [number, number]
    return supported.find((size) => {
      const [width, height] = size.split('x').map(Number) as [number, number]
      return width * y === height * x
    })
  }
  if (mode === 'image' || mode === 'svg') return undefined
  return sizes[mode].find((size) => supported.includes(size))
}

const directions: Record<Preset, string> = {
  phone:
    'Compose a phone wallpaper. Keep the focal point below the clock area, the top quarter quiet and key details clear of the edges. Do not draw a phone or interface.',
  desktop:
    'Compose a desktop wallpaper with a wide visual sweep. Place the subject off center and keep the left margin quiet for icons. Do not draw a desktop interface.',
  avatar:
    'Create a profile avatar. Center one recognizable subject, use a clean contrasting background and keep essential details inside a circular crop. Do not draw a circular frame.',
  poster:
    'Design a poster with a strong focal point, a clear visual hierarchy and generous margins for typography. Only reproduce text explicitly requested by the user.',
  product:
    'Create a studio product photograph. Preserve product geometry, colors and material details. Use soft directional lighting, controlled reflections and a grounded contact shadow. Do not invent branding.'
}

/** Keep the user's words intact and never replace localized edits with a new composition. */
export function modePrompt(
  mode: ImageStudioMode,
  prompt: string,
  marked = false,
  custom?: CustomImageMode | null,
  size?: ImageModelSize
): string {
  if (mode === 'customMode') {
    if (!custom) return prompt
    const ratio = !size && !marked && custom.ratio !== 'auto' ? 'Aspect ratio ' + custom.ratio : ''
    return [custom.instructions, ratio, prompt].filter(Boolean).join('\n\n')
  }
  if (marked || mode === 'image' || mode === 'svg') return prompt
  return prompt + '\n\n' + directions[mode]
}
