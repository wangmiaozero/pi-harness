/**
 * Centralised, validated path resolution. No string concatenation of paths —
 * everything goes through node:path and Electron's app.getPath().
 */

import path from 'node:path'
import { homedir } from 'node:os'

const isDev = () => !app.isPackaged && !process.env.NODE_ENV?.includes('production')

let app: import('electron').App

export function initAppPaths(appInstance: import('electron').App): void {
  app = appInstance
}

function userData(): string {
  return app.getPath('userData')
}

/** Pi config directory. Defaults to ~/.pi/agent, overridable by settings/env. */
export function getPiConfigDir(override?: string | null): string {
  const envOverride = process.env.PI_HARNESS_PI_CONFIG_DIR ?? process.env.PI_SWITCH_PI_CONFIG_DIR
  if (override && override.trim()) return path.resolve(expandHome(override.trim()))
  if (envOverride && envOverride.trim()) return path.resolve(expandHome(envOverride.trim()))
  return path.join(homedir(), '.pi', 'agent')
}

/** Default Pi skill directories (global). */
export function getDefaultSkillDirs(): string[] {
  const home = homedir()
  return [path.join(home, '.pi', 'agent', 'skills'), path.join(home, '.agents', 'skills')]
}

/** Expand a leading ~ in a path string. */
export function expandHome(p: string): string {
  if (p.startsWith('~')) return path.join(homedir(), p.slice(1))
  return p
}

/** Pi-Harness app settings file (Electron userData). */
export function appSettingsPath(): string {
  return path.join(userData(), 'settings.json')
}

/** Pi-Harness userData directory — for app-owned companion stores. */
export function userDataDir(): string {
  return userData()
}

/** True when running the packaged app (not `pnpm dev`). */
export function isAppPackaged(): boolean {
  return Boolean(app?.isPackaged)
}

/** Harness Control Plane policy configuration. */
export function harnessPolicyPath(): string {
  return path.join(userData(), 'harness-policy.json')
}

/** Harness Control Plane checkpoints (recovery anchors). */
export function harnessCheckpointsPath(): string {
  return path.join(userData(), 'harness-checkpoints.json')
}

/** Persisted Harness runs (Run Intelligence store). */
export function harnessRunsPath(): string {
  return path.join(userData(), 'harness-runs.json')
}

/** Persisted Harness traces (spans + replay events per run). */
export function harnessTracesPath(): string {
  return path.join(userData(), 'harness-traces.json')
}

/** Persisted Harness artifacts (metadata only). */
export function harnessArtifactsPath(): string {
  return path.join(userData(), 'harness-artifacts.json')
}

/** Persisted Harness evaluations (checks + pipeline). */
export function harnessEvaluationsPath(): string {
  return path.join(userData(), 'harness-evaluations.json')
}

/** Harness baselines (project → run) and store settings. */
export function harnessBaselinesPath(): string {
  return path.join(userData(), 'harness-baselines.json')
}

export function harnessStoreSettingsPath(): string {
  return path.join(userData(), 'harness-store-settings.json')
}

/** Multi-Agent Orchestration state (agents, tasks, teams, templates, runs). */
export function harnessOrchestrationPath(): string {
  return path.join(userData(), 'harness-orchestration.json')
}

/**
 * Generated media for a plain session: `<userData>/generate/image` and
 * `<userData>/generate/video`. The app's own profile folder, never the open
 * project, so a media page never writes into the folder Home has open.
 */
export function appGeneratedMediaPath(kind: 'image' | 'video'): string {
  return path.join(userData(), 'generate', kind)
}

/** Pi-Harness metadata file (Electron userData). */
export function appMetadataPath(): string {
  return path.join(userData(), 'metadata.json')
}

/** Pi-Harness UI state file (Electron userData). */
export function appUiStatePath(): string {
  return path.join(userData(), 'ui-state.json')
}

/** Validated, declarative user skins copied from external skin projects. */
export function customSkinsDir(): string {
  return path.join(userData(), 'custom-skins')
}

/** Main-owned directory grants created only by an explicit picker/drop action. */
export function appAuthorizedRootsPath(): string {
  return path.join(userData(), 'authorized-roots.json')
}

/** Active multi-root workspace, recents, and session bindings. */
export function appWorkspaceStatePath(): string {
  return path.join(userData(), 'workspace-state.json')
}

/** App-managed scratch workspace used when the user has not opened a folder. */
export function appDefaultWorkspacePath(): string {
  return path.join(userData(), 'workspaces', 'default')
}

/** Known app-profile identities for grouping shared Pi sessions; these paths grant no access. */
export function appDefaultWorkspaceAliases(): string[] {
  const current = userData()
  if (!['Pi-Harness', 'Pi-Harness-dev'].includes(path.basename(current))) return []
  return ['Pi-Harness', 'Pi-Harness-dev'].map((name) =>
    path.join(path.dirname(current), name, 'workspaces', 'default')
  )
}

/** Pi-Harness encrypted secret vault (non-keychain fallback). */
export function appSecretVaultPath(): string {
  return path.join(userData(), 'secrets.bin')
}

/** Backup directory (kept under userData, never inside Pi config dir). */
export function backupDir(): string {
  return path.join(userData(), 'backups')
}

/** Skill snapshots created before capability update/uninstall. */
export function capabilityBackupDir(): string {
  return path.join(userData(), 'capability-backups')
}

/** Pi-Harness-managed, user-writable Node.js runtime (never requires sudo/admin). */
export function managedNodeRoot(): string {
  const override = process.env.PI_HARNESS_NODE_ROOT?.trim()
  return override ? path.resolve(expandHome(override)) : path.join(homedir(), '.pi-harness', 'node')
}

/** User-level npm prefix used only when the existing global prefix is not writable. */
export function npmUserPrefix(): string {
  const override = process.env.PI_HARNESS_NPM_PREFIX?.trim()
  return override ? path.resolve(expandHome(override)) : path.join(homedir(), '.npm-global')
}

export function environmentDownloadsDir(): string {
  return path.join(userData(), 'environment-downloads')
}

export function environmentBackupDir(): string {
  return path.join(userData(), 'environment-backups')
}

/** Read-only Skills Collections bundled with Pi-Harness. */
export function builtinSkillsRoot(): string {
  const override = process.env.PI_HARNESS_BUILTIN_SKILLS_DIR?.trim()
  if (override) return path.resolve(expandHome(override))
  return app.isPackaged
    ? path.join(process.resourcesPath, 'builtin-skills')
    : path.join(app.getAppPath(), 'resources', 'builtin-skills')
}

/** Log file path. */
export function logFilePath(): string {
  return path.join(userData(), 'logs', 'main.log')
}

export function getIsDev(): boolean {
  return isDev()
}

export { userData }
