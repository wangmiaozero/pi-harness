import { z } from 'zod'

export const verseLimits = { upper: 12, lower: 12, banner: 10 } as const
export type VerseField = keyof typeof verseLimits

export function isVerseText(value: string, field: VerseField): boolean {
  return (
    Boolean(value.trim()) &&
    Array.from(value).length <= verseLimits[field] &&
    !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)
  )
}

const line = (field: VerseField) =>
  z
    .string()
    .max(2 * verseLimits[field])
    .refine((value) => isVerseText(value, field))
export const verseSchema = z
  .object({
    upper: line('upper'),
    lower: line('lower'),
    banner: line('banner')
  })
  .strict()
export type Verse = z.infer<typeof verseSchema>
export const frameStyles = ['imperial', 'paper', 'scroll', 'snow'] as const
export const festivalModes = ['elegant', 'festive', 'grand'] as const
export const snowDensities = ['light', 'medium', 'heavy'] as const
export const festivalRanges = {
  fontSize: [75, 120],
  scale: [75, 120],
  speed: [50, 150],
  flakeSize: [55, 165],
  opacity: [10, 100]
} as const
const percent = ([min, max]: readonly [number, number]) => z.number().int().min(min).max(max)
const flag = z.boolean()
export const effectsSchema = z
  .object({
    mode: z.enum(festivalModes),
    density: z.enum(snowDensities),
    snow: flag,
    speed: percent(festivalRanges.speed),
    flakeSize: percent(festivalRanges.flakeSize),
    opacity: percent(festivalRanges.opacity),
    swing: flag,
    fireworks: flag,
    petals: flag,
    glow: flag,
    breathe: flag,
    lanterns: flag,
    roof: flag,
    plum: flag,
    mountains: flag,
    waves: flag
  })
  .strict()

export const festivalPreferencesSchema = effectsSchema
  .extend({
    preset: z
      .string()
      .max(64)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    custom: verseSchema.optional(),
    style: z.enum(frameStyles),
    font: z.enum(['default', 'brush']),
    fontSize: percent(festivalRanges.fontSize),
    scale: percent(festivalRanges.scale),
    color: z
      .string()
      .regex(/^#[a-fA-F0-9]{6}$/)
      .optional(),
    couplets: flag,
    banner: flag
  })
  .strict()
export type FestivalPreferences = z.infer<typeof festivalPreferencesSchema>

export function modeEffects(mode: FestivalPreferences['mode']) {
  const full = mode === 'grand'
  const rich = mode !== 'elegant'
  return {
    mode,
    density: rich ? 'medium' : 'light',
    snow: rich,
    swing: rich,
    glow: rich,
    petals: full,
    fireworks: full,
    breathe: full,
    lanterns: true,
    roof: rich,
    plum: rich,
    mountains: rich,
    waves: rich
  } as const
}
