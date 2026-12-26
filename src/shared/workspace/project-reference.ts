export const MAX_PROJECT_REFERENCES = 16

export interface ProjectReference {
  kind: 'file' | 'directory'
  path: string
}

export interface SessionReference {
  kind: 'session'
  sessionId: string
  title: string
}

export type PromptProjectReference = ProjectReference | Pick<SessionReference, 'kind' | 'sessionId'>

export function promptReference(entry: PromptProjectReference): PromptProjectReference {
  return entry.kind === 'session'
    ? { kind: entry.kind, sessionId: entry.sessionId }
    : { kind: entry.kind, path: entry.path }
}

export type ComposerReference = ProjectReference | SessionReference

export interface ProjectMentionSearch {
  cwd: string
  sessionId?: string
  query: string
  kind?: ProjectReference['kind']
  recent?: ProjectReference[]
  newSessionTitle?: string
}

export interface FileMentionResult extends ProjectReference {
  group: 'project' | 'recent' | 'git'
}

export type ProjectMentionResult =
  FileMentionResult | (SessionReference & { group: 'sessions'; modified: string })

export function projectReferenceId(reference: PromptProjectReference): string {
  return reference.kind === 'session'
    ? `session:${reference.sessionId}`
    : `${reference.kind}:${reference.path}`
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

export function projectReferenceToken(reference: ComposerReference): string {
  if (reference.kind === 'session') return '@' + JSON.stringify(reference.title)
  const path = reference.path + (reference.kind === 'directory' ? '/' : '')
  return '@' + (/[\s@"'`]/u.test(path) ? JSON.stringify(path) : path)
}

/** Native Pi persists the prompt text in JSONL. Keep resource types and paths readable there. */
export function formatProjectReferencePrompt(
  message: string,
  references: readonly PromptProjectReference[]
): string {
  const unique = [
    ...new Map(references.map((entry) => [projectReferenceId(entry), entry])).values()
  ]
  const lines = unique.map(
    (entry) => {
      if (entry.kind === 'session')
        return `- Session: ${JSON.stringify(entry.sessionId)} (use read_work_session with this sessionId if needed)`
      const { kind, path } = entry
      return `- ${kind === 'file' ? 'File' : 'Directory'}: ${JSON.stringify(path + (kind === 'directory' ? '/' : ''))}`
    }
  )
  return `${message}\n\nProject references (relative to the working directory):\n${lines.join('\n')}`
}
