import { muralPreferences, muralSchema } from './mural'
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
    clear: image.optional(),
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

const coordinate = z.number().min(0).max(100)
const point = z.tuple([coordinate, coordinate])
const weather = z
  .object({
    river: z
      .object({
        presets: z
          .record(
            id,
            z
              .object({
                layout: z.enum(['town', 'open', 'close', 'still']),
                verse: z.number().int().min(0).max(47),
                mix: z.number().int().min(0).max(7).optional()
              })
              .strict()
          )
          .optional(),
        seal: z.string().max(6),
        eaves: z.array(z.tuple([point, point])).max(16),
        labels: z.record(id, label),
        verses: z
          .array(
            z
              .object({
                text: z.string().max(128),
                author: z.string().max(32),
                work: z.string().max(32)
              })
              .strict()
          )
          .min(1)
          .max(48)
      })
      .strict()
      .optional(),
    regions: z
      .array(
        z
          .object({
            id,
            name: label,
            center: point,
            radius: point,
            steam: z.boolean().optional(),
            light: z.number().int().min(0).max(7).optional(),
            outline: z.array(point).min(3).max(64).optional()
          })
          .strict()
      )
      .max(8)
      .optional(),
    panes: z.array(z.array(point).min(3).max(64)).min(1).max(12),
    lights: z.array(point).max(8),
    steam: point.optional(),
    foliage: z.array(point).max(8),
    title: label,
    subtitle: label
  })
  .strict()
const track = z
  .object({
    id,
    name: label,
    file: z
      .string()
      .max(128)
      .regex(/^assets\/audio\/[a-z0-9-]+\.mp3$/),
    license: z.string().trim().min(1).max(128),
    gain: coordinate,
    interval: z.number().int().min(30).max(71).optional(),
    weather: z.enum(['light', 'medium', 'heavy', 'storm']).optional()
  })
  .strict()
const audio = z
  .object({
    label,
    mixes: z
      .array(z.object({ name: label, levels: z.record(id, coordinate) }).strict())
      .max(8)
      .optional(),
    tracks: z
      .array(track)
      .min(1)
      .max(16)
      .refine(
        (list) =>
          new Set(list.map((t) => t.id)).size === list.length &&
          new Set(list.map((t) => t.file)).size === list.length
      )
  })
  .strict()
  .refine(
    ({ mixes, tracks }) =>
      !mixes ||
      mixes.every(
        ({ levels }) =>
          Object.values(levels).some((v) => v > 0) &&
          Object.keys(levels).every((key) => tracks.some((t) => t.id === key))
      )
  )
export type AmbientAudio = z.infer<typeof audio>
export type WindowWeather = z.infer<typeof weather>

export const themeSceneSchema = z
  .object({
    label,
    defaultId: id,
    audio: audio.optional(),
    weather: weather.optional(),
    journal: z
      .object({
        layout: z.literal('scroll').optional(),
        lantern: z.string().max(3).optional(),
        stamp: z.string().max(6).optional(),
        title: z.string().max(12),
        motto: z.string().max(32),
        seal: z.string().max(6),
        verses: z
          .array(
            z
              .object({
                text: z.string().min(1).max(90),
                author: z.string().max(24),
                work: z.string().max(32)
              })
              .strict()
          )
          .min(1)
          .max(64)
      })
      .strict()
      .optional(),
    mural: muralSchema.optional(),
    festival: festival.optional(),
    panorama: z
      .object({
        title: z.string().max(32),
        subtitle: z.string().max(64),
        layout: z.literal('poster').optional(),
        sign: z.string().max(32).optional()
      })
      .strict()
      .optional(),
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
  .refine(
    ({ items, mural, journal, festival, weather, panorama }) =>
      !mural ||
      (!journal &&
        !festival &&
        !weather &&
        !panorama &&
        items.length === Object.keys(mural.presets).length &&
        items.every((item) => Object.hasOwn(mural.presets, item.id))),
    'Expected one mural preset per scene'
  )
  .refine(({ weather, items, audio }) => {
    const river = weather?.river
    if (!river?.presets) return true
    return Object.entries(river.presets).every(
      ([key, preset]) =>
        items.some((item) => item.id === key) &&
        preset.verse < river.verses.length &&
        (preset.mix === undefined || Boolean(audio?.mixes?.[preset.mix]))
    )
  }, 'River presets must reference existing scenes, verses and mixes')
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
        mural: muralPreferences.optional(),
        festival: festivalPreferencesSchema.partial().optional()
      })
      .strict()
  )
  .refine((entries) => Object.keys(entries).length <= 64)

export type ScenePreferences = z.infer<typeof scenePreferencesSchema>
