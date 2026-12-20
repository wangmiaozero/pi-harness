import { z } from 'zod'

// Material names are fixed by the renderer. Packs only supply local images and defaults.
export const muralGroups = {
  frame: ['flag', 'flutter', 'crest', 'stars', 'border', 'ribbon', 'undulate'],
  figures: ['monument', 'sunlit', 'left', 'right'],
  transit: [
    'train',
    'travel',
    'windows',
    'airship',
    'flight',
    'wind',
    'rotate',
    'robot',
    'ship',
    'lights'
  ],
  garden: [
    'sun',
    'halo',
    'rays',
    'clouds',
    'birds',
    'flowers',
    'sway',
    'wheat',
    'breeze',
    'plum',
    'petals',
    'dust',
    'fountain',
    'reflection'
  ],
  lettering: ['heading', 'subheading', 'inscription', 'source', 'outline', 'shadow'],
  display: ['night', 'static', 'reduce', 'focus']
} as const
export type MuralSwitch = (typeof muralGroups)[keyof typeof muralGroups][number]
export const muralSwitches = Object.values(muralGroups).flat()
export const muralRanges = {
  brightness: [50, 140, 100],
  saturation: [0, 160, 100],
  tint: [-100, 100, 0],
  mask: [0, 100, 4],
  panel: [75, 100, 95],
  grain: [0, 100, 34],
  strength: [0, 100, 100],
  flagSize: [30, 155, 100],
  flagX: [-30, 40, 0],
  flagY: [-7, 20, 0],
  flagSpeed: [20, 200, 100],
  amplitude: [10, 200, 100],
  flagOpacity: [0, 100, 100],
  scale: [50, 145, 100],
  x: [-65, 10, 0],
  y: [-5, 50, 0],
  opacity: [0, 100, 100],
  castX: [-60, 15, 0],
  castY: [-30, 22, 0],
  leftSize: [40, 140, 100],
  leftX: [-50, 60, 0],
  leftY: [-35, 25, 0],
  velocity: [30, 200, 100],
  interval: [0, 90, 12],
  airCount: [1, 3, 2],
  airSpeed: [20, 200, 100],
  altitude: [-2, 26, 0],
  rotation: [20, 200, 100],
  flock: [1, 6, 3],
  birdSpeed: [25, 200, 100],
  fontSize: [55, 140, 100],
  spacing: [-4, 18, 2],
  leading: [100, 180, 125],
  textX: [-2, 40, 0],
  textY: [-2, 50, 0],
  textOpacity: [0, 100, 100],
  speed: [25, 180, 100],
  density: [0, 18, 9]
} as const
export type MuralRange = keyof typeof muralRanges
export const muralKeys = Object.keys(muralRanges) as MuralRange[]
const id = z
  .string()
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
const line = z
  .string()
  .max(96)
  .regex(/^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]*$/u)
const color = z.string().regex(/^#[a-f0-9]{6}$/i)
export const muralFonts = ['serif', 'sans', 'kai'] as const
export const finishes = ['stone', 'granite', 'bronze'] as const
export const casts = ['group', 'readers', 'horizon'] as const
const values = z.partialRecord(z.enum(muralKeys), z.number().int()).refine((data) =>
  muralKeys.every((k) => {
    const v = data[k]
    return v === undefined || (v >= muralRanges[k][0] && v <= muralRanges[k][1])
  })
)
const preset = z
  .object({
    title: line.max(40),
    subtitle: line,
    caption: line,
    cast: z.enum(casts),
    switches: z.partialRecord(z.enum(muralSwitches), z.boolean()),
    values
  })
  .strict()

export const muralSchema = z
  .object({
    presets: z.record(id, preset).refine((data) => Object.keys(data).length <= 32),
    lines: z
      .array(z.object({ text: line.min(1), source: line.max(56).optional() }).strict())
      .max(48)
  })
  .strict()
export type Mural = z.infer<typeof muralSchema>
const custom = preset.partial().extend({
  font: z.enum(muralFonts).optional(),
  finish: z.enum(finishes).optional(),
  ink: color.optional(),
  trim: color.optional(),
  line: z.number().int().min(-1).max(47).optional()
})
export const muralPreferences = z
  .record(id, custom)
  .refine((data) => Object.keys(data).length <= 32)
export type MuralEdits = z.infer<typeof custom>
