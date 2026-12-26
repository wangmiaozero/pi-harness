import {
  isProjectReferencePath,
  MAX_PROJECT_REFERENCES,
  projectReferenceId,
  projectReferenceToken,
  type ComposerReference,
  type ProjectReference,
  type SessionReference
} from '@shared/workspace/project-reference'

export interface ActiveMention {
  start: number
  end: number
  query: string
}

export type DraftProjectReference = ComposerReference & { start: number }

export type RecentMention = ProjectReference | { kind: 'skill'; name: string }

export function findActiveMention(text: string, cursor: number | null): ActiveMention | null {
  if (cursor === null || cursor < 0 || cursor > text.length) return null
  const before = text.slice(0, cursor)
  // A quoted query supports spaces and punctuation. Bare queries stop at whitespace.
  const match = /(?:^|\s)@("(?:[^"\\\n]|\\.)*"?|[^\s@"<>]*)$/u.exec(before)
  if (!match) return null
  const raw = match[1]
  const start = cursor - raw.length - 1
  const after = text.slice(cursor)
  const quoted = raw.startsWith('"')
  if (!quoted && /^(?:[^\s@"<>]*)@/u.test(after)) return null
  const tail = quoted
    ? raw.endsWith('"') && raw.length > 1
      ? ''
      : /^(?:[^"\\\n]|\\.)*"?/u.exec(after)?.[0]
    : /^[^\s@"<>]*/u.exec(after)?.[0]
  const query = quoted ? raw.slice(1).replace(/"$/, '') : raw
  return { start, end: cursor + (tail?.length ?? 0), query }
}

export function referenceEnd(reference: DraftProjectReference): number {
  return reference.start + projectReferenceToken(reference).length
}

export function moveReferences(
  references: readonly DraftProjectReference[],
  start: number,
  end: number,
  insertedLength: number
): DraftProjectReference[] {
  return references.flatMap((reference) => {
    if (referenceEnd(reference) <= start) return [reference]
    if (reference.start >= end) {
      return [{ ...reference, start: reference.start + insertedLength - (end - start) }]
    }
    return []
  })
}

export function reconcileReferences(
  references: readonly DraftProjectReference[],
  previous: string,
  next: string
): DraftProjectReference[] {
  if (!references.length || previous === next) return [...references]
  const { start, removed, inserted } = textEdit(previous, next)
  return referencesInText(
    moveReferences(references, start, start + removed.length, inserted.length),
    next
  )
}

export function textEdit(previous: string, next: string) {
  let start = 0
  while (start < previous.length && start < next.length && previous[start] === next[start]) start++
  let oldEnd = previous.length
  let newEnd = next.length
  while (oldEnd > start && newEnd > start && previous[oldEnd - 1] === next[newEnd - 1]) {
    oldEnd--
    newEnd--
  }
  return { start, removed: previous.slice(start, oldEnd), inserted: next.slice(start, newEnd) }
}

export function referencesInText(
  references: readonly DraftProjectReference[],
  text: string
): DraftProjectReference[] {
  return references.filter((reference) => {
    const end = referenceEnd(reference)
    return (
      (reference.start === 0 || /\s/u.test(text[reference.start - 1])) &&
      (end === text.length || /\s/u.test(text[end])) &&
      text.slice(reference.start, end) === projectReferenceToken(reference)
    )
  })
}

export function recentMentionId(recent: RecentMention): string {
  return recent.kind === 'skill' ? `skill:${recent.name}` : projectReferenceId(recent)
}

const RECENT_KEY = 'pi-harness.composer-recent-mentions.v1'
const DRAFT_KEY = 'pi-harness.composer-reference-drafts.v1'

function readEntries(key: string): [string, unknown][] {
  try {
    return Object.entries(JSON.parse(localStorage.getItem(key) ?? '{}'))
  } catch {
    return []
  }
}

function saveEntry(key: string, scope: string, value: unknown) {
  try {
    const others = readEntries(key)
      .filter(([id]) => id !== scope)
      .slice(0, 23)
    const entries = value === null ? others : [[scope, value], ...others]
    localStorage.setItem(key, JSON.stringify(Object.fromEntries(entries)))
  } catch {
    // Storage is optional for composer state.
  }
}

function validMentions(raw: unknown): (RecentMention | SessionReference)[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((item): item is RecentMention | SessionReference => {
      if (item?.kind === 'skill') return typeof item.name === 'string' && item.name.length <= 128
      if (item?.kind === 'session')
        return (
          typeof item.sessionId === 'string' &&
          item.sessionId.length > 0 &&
          item.sessionId.length <= 128 &&
          typeof item.title === 'string' &&
          item.title.length > 0 &&
          item.title.length <= 256
        )
      return (
        (item?.kind === 'file' || item?.kind === 'directory') &&
        typeof item.path === 'string' &&
        isProjectReferencePath(item.path)
      )
    })
    .slice(0, MAX_PROJECT_REFERENCES)
}

export function recentProjectMentions(cwd: string): RecentMention[] {
  return validMentions(readEntries(RECENT_KEY).find(([root]) => root === cwd)?.[1]).filter(
    (item): item is RecentMention => item.kind !== 'session'
  )
}

export function rememberProjectMention(cwd: string, entry: RecentMention) {
  const id = recentMentionId(entry)
  const recent = recentProjectMentions(cwd).filter((item) => recentMentionId(item) !== id)
  saveEntry(RECENT_KEY, cwd, [entry, ...recent].slice(0, MAX_PROJECT_REFERENCES))
}

interface ReferenceDraft {
  text: string
  skill: string | null
  cwd: string
  references: DraftProjectReference[]
}

export function restoreReferenceDrafts(): Record<string, ReferenceDraft> {
  return Object.fromEntries(
    readEntries(DRAFT_KEY).flatMap(([key, raw]) => {
      const snapshot = raw as Partial<ReferenceDraft> | null
      if (
        !snapshot ||
        typeof snapshot.text !== 'string' ||
        snapshot.text.length > 200_000 ||
        typeof snapshot.cwd !== 'string' ||
        !Array.isArray(snapshot.references)
      )
        return []
      const text = snapshot.text
      const references = referencesInText(
        validMentions(snapshot.references).filter(
          (item): item is DraftProjectReference =>
            item.kind !== 'skill' &&
            'start' in item &&
            typeof item.start === 'number' &&
            Number.isSafeInteger(item.start) &&
            item.start >= 0
        ),
        text
      )
      if (!references.length) return []
      const skill =
        typeof snapshot.skill === 'string' && /^[a-z0-9._-]{1,128}$/i.test(snapshot.skill)
          ? snapshot.skill
          : null
      return [[key, { text, cwd: snapshot.cwd, skill, references }]]
    })
  )
}

export function saveReferenceDraft(key: string, snapshot: ReferenceDraft | null) {
  saveEntry(DRAFT_KEY, key, snapshot)
}
