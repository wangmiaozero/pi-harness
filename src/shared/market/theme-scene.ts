import { z } from 'zod'
import {
  effectsSchema,
  festivalPreferencesSchema,
  frameStyles,
  verseSchema,
  modeEffects,
  type FestivalPreferences
} from './festival'

// Keep all paths inside the theme's own assets/ tree and within pi-market's segment limit.
const image = z
  .string()
  .max(256)
  .regex(/^assets\/(?:[\w][\w.-]*\/){0,5}[\w][\w.-]*\.(?:webp|png|jpe?g)$/i)
const id = z
  .string()
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
const label = z
  .record(z.string().regex(/^[a-z]{2}-[A-Z]{2}$/), z.string().trim().min(1).max(64))
  .refine((labels) => Boolean(labels['en-US']), 'An English fallback label is required')

/** A single decoration in a shared scene. Anchors are fractions of the transparent square. */
const subject = z
  .object({
    id,
    name: label,
    image,
    thumbnail: image,
    scale: z.number().min(0.5).max(1),
    anchorX: z.number().min(0).max(1),
    anchorY: z.number().min(0).max(1),
    floating: z.boolean().optional()
  })
  .strict()

const festival = z
  .object({
    presets: z
      .array(verseSchema.extend({ id, name: label }))
      .min(1)
      .max(16)
      .refine(
        (entries) =>
          entries.every((entry) => entry.id !== 'custom') &&
          new Set(entries.map((x) => x.id)).size === entries.length
      ),
    styles: z
      .array(z.enum(frameStyles))
      .min(1)
      .max(frameStyles.length)
      .refine((styles) => new Set(styles).size === styles.length),
    defaults: effectsSchema.partial().optional()
  })
  .strict()
export type Festival = z.infer<typeof festival>

export function festivalPreferences(
  config: Festival,
  saved?: Partial<FestivalPreferences>
): FestivalPreferences {
  const defaults = config.defaults
  const preset = saved?.preset
  return {
    ...modeEffects(defaults?.mode ?? 'grand'),
    speed: 100,
    flakeSize: 100,
    opacity: 85,
    ...defaults,
    ...(saved?.mode && saved.mode !== defaults?.mode ? modeEffects(saved.mode) : {}),
    couplets: true,
    banner: true,
    font: 'default',
    fontSize: 100,
    scale: 100,
    ...saved,
    preset:
      preset &&
      ((preset === 'custom' && saved.custom) || config.presets.some((p) => p.id === preset))
        ? preset
        : config.presets[0]!.id,
    style: saved?.style && config.styles.includes(saved.style) ? saved.style : config.styles[0]!
  }
}
export function festivalVerse(config: Festival, prefs: FestivalPreferences) {
  // An invalid edit must stay in the form, separate from the last valid preview and saved verse.
  if (prefs.preset === 'custom' && prefs.custom) return { ...prefs.custom }
  const { upper, lower, banner } =
    config.presets.find((p) => p.id === prefs.preset) ?? config.presets[0]!
  return { upper, lower, banner }
}

export const themeSceneSchema = z
  .object({
    label,
    defaultId: id,
    festival: festival.optional(),
    layers: z
      .object({
        texture: image.optional(),
        topLeft: image.optional(),
        topRight: image.optional(),
        sun: image.optional(),
        horizon: image.optional(),
        base: image.optional()
      })
      .strict(),
    items: z.array(subject).min(1).max(32)
  })
  .strict()
  .refine(({ defaultId, items }) => {
    const ids = new Set(items.map((item) => item.id))
    return ids.size === items.length && ids.has(defaultId)
  }, 'Scene items must be unique and include the default')

export type ThemeScene = z.infer<typeof themeSceneSchema>

export const scenePreferencesSchema = z
  .record(
    id,
    z
      .object({
        selected: id,
        visible: z.boolean(),
        size: z.number().int().min(60).max(120),
        intensity: z.number().int().min(0).max(100),
        texture: z.boolean(),
        festival: festivalPreferencesSchema.partial().optional()
      })
      .strict()
  )
  .refine((entries) => Object.keys(entries).length <= 64)

export type ScenePreferences = z.infer<typeof scenePreferencesSchema>
