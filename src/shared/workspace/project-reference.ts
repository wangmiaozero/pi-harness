export const MAX_PROJECT_REFERENCES = 16

export interface ProjectReference {
  kind: 'file' | 'directory'
  path: string
}

export interface ProjectMentionSearch {
  cwd: string
  sessionId?: string
  query: string
  kind?: ProjectReference['kind']
  recent?: ProjectReference[]
}

export interface ProjectMentionResult extends ProjectReference {
  group: 'project' | 'recent' | 'git'
}

export function projectReferenceId(reference: ProjectReference): string {
  return `${reference.kind}:${reference.path}`
}

export function isProjectReferencePath(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= 2048 &&
    // eslint-disable-next-line no-control-regex -- Single-line paths exclude control characters.
    !/[\\\u0000-\u001f\u007f]/u.test(value) &&
    !/^[a-z]:/i.test(value) &&
    value.split('/').every((segment) => segment && segment !== '.' && segment !== '..')
  )
}

export function projectReferenceToken(reference: ProjectReference): string {
  const path = reference.path + (reference.kind === 'directory' ? '/' : '')
  return '@' + (/[\s@"'`]/u.test(path) ? JSON.stringify(path) : path)
}

/** Native Pi persists the prompt text in JSONL. Keep resource types and paths readable there. */
export function formatProjectReferencePrompt(
  message: string,
  references: readonly ProjectReference[]
): string {
  const unique = [
    ...new Map(references.map((entry) => [projectReferenceId(entry), entry])).values()
  ]
  const lines = unique.map(
    ({ kind, path }) =>
      `- ${kind === 'file' ? 'File' : 'Directory'}: ${JSON.stringify(path + (kind === 'directory' ? '/' : ''))}`
  )
  return `${message}\n\nProject references (relative to the working directory):\n${lines.join('\n')}`
}
