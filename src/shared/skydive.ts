import { z } from 'zod'
import type { AgentSettingsAPI } from './agent-settings/schema'

const shortcut = z
  .string()
  .regex(
    /^(?:CommandOrControl|Alt|Control|Command)\+(?:Shift\+|Alt\+)?(?:[A-Z0-9]|Escape|Space|F[1-9])$/
  )
export const preferences = z
  .strictObject({
    wake: shortcut,
    emergency: shortcut,
    model: z.string().max(512),
    input: z.string().max(256),
    output: z.string().max(256),
    top: z.boolean(),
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
  top: true
}
export const region = z.strictObject({
  x: z.int().min(0),
  y: z.int().min(0),
  width: z.int().positive(),
  height: z.int().positive()
})
export type Rect = z.infer<typeof region>
export const mode = z.enum(['observe', 'review', 'auto'])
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
  z.strictObject({ op: z.literal('share'), source: z.string().max(128), crop: region.optional() }),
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
