/**
 * Pi-Harness metadata — domain fields that must NOT be written into Pi config
 * (enabled flags, display names, timeouts, capability badges, etc.).
 */

import { appMetadataPath } from './app-paths'
import { JsonStore } from './storage'
import type { CapabilityMetadata } from '@shared/capabilities/types'
import type { ProviderAdvancedSettings } from '@shared/providers/advanced-settings'
import type { BuiltinSkillCategory, PiPackageScope } from '@shared/ipc/api-types'

export interface ProviderMeta {
  /** Pi-Harness internal provider name; Pi models.json has no equivalent field. */
  name?: string
  displayName?: string
  enabled?: boolean
  timeout?: number | null
  advanced?: ProviderAdvancedSettings
  /** Recover chat requests the upstream refuses (tools + reasoning) through its Responses API. */
  gateway?: boolean
  apiKeyRef?: string | null
  /** Preferred model id used for connection tests and bootstrap. */
  defaultModelId?: string | null
  createdAt?: number
  updatedAt?: number
}

export interface ModelMeta {
  displayName?: string
  enabled?: boolean
  showInImages?: boolean
  capabilities?: {
    text?: boolean
    vision?: boolean
    tools?: boolean
    reasoning?: boolean
    streaming?: boolean
    audio?: boolean
    image?: boolean
    /** Mirror of the model's models.json `video` block, read only when that block is absent. */
    video?: { t2v?: boolean; i2v?: boolean }
  }
  /** Mirror of the model's models.json `video` block; written for older builds. */
  media?: import('@shared/video/types').VideoModelMedia
  createdAt?: number
  updatedAt?: number
}

export interface BuiltinSkillOwnership {
  collectionId: string
  skillId: string
  category: BuiltinSkillCategory
  scope: PiPackageScope
  projectRoot: string | null
  installedPath: string
  sourcePath: string
  installedAt: string
  sourceCommit: string
  sourceHash: string
}

export interface BuiltinSkillOwnershipManifest {
  schemaVersion: 1
  installed: Record<string, BuiltinSkillOwnership>
}

export interface AppMetadata {
  providers: Record<string, ProviderMeta>
  /** key: `${providerKey}::${modelId}` */
  models: Record<string, ModelMeta>
  /** Pi-Harness-only capability state. Never written into Pi native settings. */
  capabilities: Record<string, CapabilityMetadata>
  /** Ownership only; Pi still discovers installed standalone Skills from the filesystem. */
  builtinSkills: BuiltinSkillOwnershipManifest
  /** Codex's Fast: priority processing on the models that offer it. */
  fastMode?: boolean
}

const DEFAULTS: AppMetadata = {
  providers: {},
  models: {},
  capabilities: {},
  builtinSkills: { schemaVersion: 1, installed: {} }
}

export function modelMetaKey(providerKey: string, modelId: string): string {
  return `${providerKey}::${modelId}`
}

export function createMetadataStore(): JsonStore<AppMetadata> {
  return new JsonStore(appMetadataPath(), DEFAULTS)
}
