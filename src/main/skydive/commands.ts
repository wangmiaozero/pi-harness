import { app } from 'electron'
import { createRequire } from 'node:module'
import path from 'node:path'
import { resolvePreload } from '../window/preload-path'

// OpenSky's native drivers and the typed bar share the same command vocabulary.
const root = !process.versions.electron
  ? path.resolve(import.meta.dirname, '../../..')
  : app.isPackaged
    ? app.getAppPath()
    : path.resolve(path.dirname(resolvePreload()), '../..')
export const loadSky = createRequire(path.join(root, 'resources/skydive/package.json'))

export type OpenCommand = { action: 'open' | 'search'; text: string }
export type LocalStep =
  | OpenCommand
  | { action: 'press' | 'type' | 'label'; text: string }
  | { action: 'scroll'; dy: number }
  | { action: 'click' | 'right_click' | 'double_click' }
  | { action: 'record' | 'copy_region' }

interface Commands {
  match(text: string): LocalStep | undefined
  reset(): void
  completed(step: LocalStep): void
}
export const { LocalCommands, appNames, programs, folders } = loadSky('./commands') as {
  LocalCommands: new () => Commands
  appNames: string[]
  programs: Record<string, [string, string | null]>
  folders: ('desktop' | 'downloads' | 'documents' | 'pictures' | 'videos')[]
}
