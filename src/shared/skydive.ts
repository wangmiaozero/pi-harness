import { z } from 'zod'
import { PERMISSION_MODES } from './workspace/permission-mode'
import type { AgentSettingsAPI } from './agent-settings/schema'

const shortcut = z
  .string()
  .regex(
    /^(?:CommandOrControl|Alt|Control|Command)\+(?:Shift\+|Alt\+)?(?:[A-Z0-9]|Escape|Space|F[1-9])$/
  )
const approval = z.enum(PERMISSION_MODES)
export const preferences = z
  .strictObject({
    wake: shortcut,
    emergency: shortcut,
    model: z.string().max(512),
    input: z.string().max(256),
    output: z.string().max(256),
    approval: approval.default('auto'),
    x: z.int().optional(),
    y: z.int().optional()
  })
  .refine((s) => s.wake !== s.emergency)
export type Preferences = z.infer<typeof preferences>
export const defaults: Preferences = {
  wake: 'CommandOrControl+Shift+Space',
  emergency: 'CommandOrControl+Shift+Escape',
  model: '',
  input: '',
  output: '',
  approval: 'auto'
}
export const region = z.strictObject({
  x: z.int().min(0),
  y: z.int().min(0),
  width: z.int().positive(),
  height: z.int().positive()
})
export type Rect = z.infer<typeof region>
// Logical sizes before the panel zoom is applied. Only the capsule and visible
// response surfaces participate in hit-testing inside the transparent window.
export const capsule = { width: 274, height: 60, outputWidth: 396, maxHeight: 464 } as const
const surfaceRect = z.strictObject({
  x: z.int().min(0).max(capsule.outputWidth),
  y: z.int().min(0).max(capsule.maxHeight),
  width: z.int().positive().max(capsule.outputWidth),
  height: z.int().positive().max(capsule.maxHeight)
})
export const mode = z.enum(['observe', 'control'])
export const hostCommand = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('toggle') }),
  z.strictObject({ op: z.literal('status') }),
  z.strictObject({ op: z.literal('preferences'), value: preferences }),
  z.strictObject({
    op: z.literal('style'),
    language: z.string().max(12),
    tokens: z.record(z.string().regex(/^--[a-z-]{1,42}$/), z.string().max(160)),
    zoom: z.number().min(0.5).max(4)
  })
])
export const barCommand = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.enum([
      'init',
      'checkPermissions',
      'sources',
      'models',
      'unshare',
      'pause',
      'resume',
      'stop',
      'close',
      'interrupt',
      'clear'
    ])
  }),
  z.strictObject({
    op: z.literal('openPrivacy'),
    target: z.enum(['accessibility', 'screen', 'microphone'])
  }),
  z.strictObject({ op: z.literal('expand'), open: z.boolean() }),
  z.strictObject({
    op: z.literal('surface'),
    height: z.int().min(capsule.height).max(capsule.maxHeight),
    regions: z.array(surfaceRect).max(16)
  }),
  z.strictObject({ op: z.literal('passThrough'), enabled: z.boolean() }),
  z.strictObject({
    op: z.literal('share'),
    source: z.string().max(128),
    crop: region.optional(),
    mode: mode.optional()
  }),
  z.strictObject({ op: z.literal('approval'), value: approval }),
  z.strictObject({ op: z.literal('policy'), mode, coding: z.boolean() }),
  z.strictObject({ op: z.literal('prompt'), text: z.string().trim().min(1).max(4000) }),
  z.strictObject({ op: z.literal('model'), key: z.string().min(1).max(512) }),
  z.strictObject({ op: z.literal('answer'), id: z.string().uuid(), allow: z.boolean() })
])
export type BarCommand = z.infer<typeof barCommand>
export type Phase = 'closed' | 'starting' | 'open' | 'listening' | 'working' | 'paused' | 'error'
export type Status = { active: boolean; phase: Phase; prefs: Preferences; issue?: string }
export interface ModelChoice {
  key: string
  vision: boolean
}
export interface Panel {
  phase: Phase
  issue?: string
  prefs: Preferences
  models: ModelChoice[]
  sources: { id: string; label: string }[]
  source: string
  mode: z.infer<typeof mode>
  coding: boolean
  paused: boolean
  control: boolean
  privacyApp?: string
  combinedAccess?: boolean
  controlBlock?: 'window' | 'accessibility' | 'unsupported' | 'emergency'
  mic: string
  screen: string
  audit: string[]
  chat: { role: string; text: string }[]
  preview?: { id: string; action: string; text: string; where: string }
}
export type BarEvent =
  | { op: 'panel'; panel: Panel }
  | { op: 'frame'; url: string }
  | Extract<z.infer<typeof hostCommand>, { op: 'style' }>
export interface SkyAPI {
  request(input: z.infer<typeof hostCommand>): Promise<Status>
  subscribe(listener: (s: Status) => void): () => void
}
export interface BarAPI {
  request(input: BarCommand): Promise<void>
  subscribe(listener: (event: BarEvent) => void): () => void
  voice: Omit<AgentSettingsAPI['voice'], 'save' | 'review'>
}
