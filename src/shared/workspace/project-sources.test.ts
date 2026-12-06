import { describe, expect, it } from 'vitest'
import {
  canPickFoldersAndFilesTogether,
  droppedProjectSourceKind,
  isCodeWorkspacePath,
  splitProjectSources
} from './project-sources'

describe('project sources', () => {
  it('recognizes workspace files regardless of case', () => {
    expect(isCodeWorkspacePath('/code/Combined.code-workspace')).toBe(true)
    expect(isCodeWorkspacePath('C:\\Code\\Combined.CODE-WORKSPACE')).toBe(true)
    expect(isCodeWorkspacePath('/code/code-workspace')).toBe(false)
    expect(isCodeWorkspacePath('/code/notes.code-workspace.txt')).toBe(false)
  })

  it('splits a selection into one workspace file and extra folders', () => {
    expect(splitProjectSources(['/code/server'])).toEqual({
      workspaceFile: null,
      directories: ['/code/server']
    })
    expect(
      splitProjectSources(['/code/docs', '/code/A.code-workspace', '/code/B.code-workspace'])
    ).toEqual({ workspaceFile: '/code/A.code-workspace', directories: ['/code/docs'] })
    expect(splitProjectSources([])).toEqual({ workspaceFile: null, directories: [] })
  })

  it('accepts dropped folders and workspace files only', () => {
    expect(droppedProjectSourceKind({ isDirectory: true, isFile: false, name: 'server' })).toBe(
      'directory'
    )
    expect(
      droppedProjectSourceKind({ isDirectory: false, isFile: true, name: 'Team.code-workspace' })
    ).toBe('workspace-file')
    expect(
      droppedProjectSourceKind({ isDirectory: false, isFile: true, name: 'README.md' })
    ).toBeNull()
    expect(droppedProjectSourceKind(null)).toBeNull()
    expect(droppedProjectSourceKind(undefined)).toBeNull()
  })

  it('combines file and folder picking only where the system dialog supports it', () => {
    expect(canPickFoldersAndFilesTogether('darwin')).toBe(true)
    expect(canPickFoldersAndFilesTogether('win32')).toBe(false)
    expect(canPickFoldersAndFilesTogether('linux')).toBe(false)
  })
})
