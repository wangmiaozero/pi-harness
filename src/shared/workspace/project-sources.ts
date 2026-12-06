const WORKSPACE_FILE_SUFFIX = '.code-workspace'

export function isCodeWorkspacePath(source: string): boolean {
  return source.toLowerCase().endsWith(WORKSPACE_FILE_SUFFIX)
}

export interface ProjectSources {
  workspaceFile: string | null
  directories: string[]
}

/** The first workspace file wins; selected folders join it as extra roots. */
export function splitProjectSources(sources: readonly string[]): ProjectSources {
  return {
    workspaceFile: sources.find(isCodeWorkspacePath) ?? null,
    directories: sources.filter((source) => !isCodeWorkspacePath(source))
  }
}

export type DroppedProjectSourceKind = 'directory' | 'workspace-file'

export function droppedProjectSourceKind(
  entry: { isDirectory: boolean; isFile: boolean; name: string } | null | undefined
): DroppedProjectSourceKind | null {
  if (!entry) return null
  if (entry.isDirectory) return 'directory'
  if (entry.isFile && isCodeWorkspacePath(entry.name)) return 'workspace-file'
  return null
}

/**
 * Electron shows only a folder picker on Windows and Linux when a dialog asks
 * for both files and folders, so `.code-workspace` files need another entry there.
 */
export function canPickFoldersAndFilesTogether(platform: string): boolean {
  return platform !== 'win32' && platform !== 'linux'
}
