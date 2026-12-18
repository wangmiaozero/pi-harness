import { z } from 'zod'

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

export const themeSceneSchema = z
  .object({
    label,
    defaultId: id,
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
        texture: z.boolean()
      })
      .strict()
  )
  .refine((entries) => Object.keys(entries).length <= 64)

export type ScenePreferences = z.infer<typeof scenePreferencesSchema>
