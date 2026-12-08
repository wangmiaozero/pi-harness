import type { FileSearchHit, FileTreeEntry, SessionInfo } from '@shared/types/workspace'

/**
 * `@` in the composer browses the workspace like a path picker: one list mixes
 * folders and files of the level being typed, and folders open the next level.
 * `#` lists earlier chats, and a chosen chat becomes a reference chip so the
 * prompt can carry its session log path.
 */
export interface ActiveReferenceMention {
  start: number
  end: number
  query: string
}

export interface ReferencePathOption {
  kind: 'file' | 'directory'
  /** Absolute path keeps the option list stable while the query changes. */
  id: string
  label: string
  detail: string
  /** Workspace-relative path inserted after `@` (folders get a trailing slash). */
  reference: string
}

export interface ReferenceChatOption {
  kind: 'chat'
  id: string
  label: string
  detail: string
  path: string
}

/** `@` only picks paths; `#` picks chats. */
export type ReferenceOption = ReferencePathOption

/** Deep matches stay short; folders, files and chats list every entry they have. */
export const REFERENCE_GROUP_LIMIT = 6

/** Deep matches only make sense once the typed name is worth searching for. */
export const REFERENCE_SEARCH_MIN_LENGTH = 2

export function findActiveReferenceMention(
  text: string,
  cursor: number | null
): ActiveReferenceMention | null {
  return findActiveMention(text, cursor, '@')
}

/** `#` opens the chat picker so a prompt can point at another conversation. */
export function findActiveChatReferenceMention(
  text: string,
  cursor: number | null
): ActiveReferenceMention | null {
  return findActiveMention(text, cursor, '#')
}

function findActiveMention(
  text: string,
  cursor: number | null,
  trigger: '@' | '#'
): ActiveReferenceMention | null {
  if (cursor === null || cursor < 0 || cursor > text.length) return null
  const match = new RegExp(`(^|\\s)${trigger}([^\\s${trigger}]*)$`).exec(text.slice(0, cursor))
  if (!match) return null
  const query = match[2]
  const stop = new RegExp(`[\\s${trigger}]`)
  let end = cursor
  while (end < text.length && !stop.test(text[end])) end += 1
  return { start: cursor - query.length - 1, end, query }
}

/**
 * `src/ma` browses `src` while filtering for `ma`; a trailing slash lists the
 * whole next level with an empty filter.
 */
export function splitReferenceQuery(query: string): { dirPart: string; leaf: string } {
  const slash = query.lastIndexOf('/')
  if (slash === -1) return { dirPart: '', leaf: query }
  return { dirPart: query.slice(0, slash), leaf: query.slice(slash + 1) }
}

/** Drops empty, current and parent segments so a mention cannot walk upwards. */
export function normalizeReferenceDirectory(dirPart: string): string {
  return dirPart
    .split(/[\\/]+/)
    .filter((segment) => segment && segment !== '.' && segment !== '..')
    .join('/')
}

export function joinReferencePath(base: string, relative: string): string {
  const root = base.replace(/[\\/]+$/, '')
  if (!relative) return root
  const separator = root.includes('\\') ? '\\' : '/'
  return `${root}${separator}${relative.split('/').join(separator)}`
}

export function referenceRelativePath(target: string, base: string): string {
  const root = base.replace(/[\\/]+$/, '')
  const relative = target.startsWith(root)
    ? target.slice(root.length).replace(/^[\\/]+/, '')
    : target
  return relative.split(/[\\/]+/).join('/')
}

export function replaceReferenceMention(
  text: string,
  mention: ActiveReferenceMention,
  reference: string
): { text: string; cursor: number } {
  const suffix = text.slice(mention.end)
  const needsSpace = suffix.length > 0 && !/^\s/.test(suffix)
  const replacement = `@${reference}${needsSpace ? ' ' : suffix ? '' : ' '}`
  return {
    text: `${text.slice(0, mention.start)}${replacement}${suffix}`,
    cursor: mention.start + replacement.length
  }
}

/** Keeps the mention open on the next level instead of inserting a finished reference. */
export function enterReferenceDirectory(
  text: string,
  mention: ActiveReferenceMention,
  directory: string
): { text: string; cursor: number } {
  const replacement = `@${directory.replace(/[\\/]+$/, '')}/`
  return {
    text: `${text.slice(0, mention.start)}${replacement}${text.slice(mention.end)}`,
    cursor: mention.start + replacement.length
  }
}

export function removeReferenceMention(
  text: string,
  mention: ActiveReferenceMention
): { text: string; cursor: number } {
  const before = text.slice(0, mention.start).trimEnd()
  const after = text.slice(mention.end).trimStart()
  const separator = before && after ? ' ' : ''
  return {
    text: `${before}${separator}${after}`,
    cursor: before.length + separator.length
  }
}

export interface ReferenceEntryContext {
  base: string
  /** Only segments of the typed leaf narrow this level. */
  leaf: string
}

/** Folders first, then files, each ranked by how early the name matches. */
export function referencePathOptions(
  entries: readonly FileTreeEntry[],
  { base, leaf }: ReferenceEntryContext
): ReferencePathOption[] {
  const needle = leaf.trim().toLowerCase()
  const rank = (name: string): number => (needle && name.toLowerCase().startsWith(needle) ? 0 : 1)
  return entries
    .filter((entry) => !needle || entry.name.toLowerCase().includes(needle))
    .map((entry) => {
      const relative = referenceRelativePath(entry.path, base)
      return {
        kind: entry.isDirectory ? ('directory' as const) : ('file' as const),
        id: entry.path,
        label: entry.name,
        detail: entry.isDirectory ? `${relative}/` : relative,
        reference: relative
      }
    })
    .sort(
      (a, b) =>
        Number(b.kind === 'directory') - Number(a.kind === 'directory') ||
        rank(a.label) - rank(b.label) ||
        a.label.localeCompare(b.label)
    )
}

/** Workspace-wide name matches outside the level currently on screen. */
export function referenceMatchOptions(
  hits: readonly FileSearchHit[],
  { base, leaf, shown }: ReferenceEntryContext & { shown: readonly string[] }
): ReferencePathOption[] {
  const needle = leaf.trim().toLowerCase()
  const visible = new Set(shown)
  return hits
    .filter(
      (hit) =>
        hit.absolutePath.startsWith(base.replace(/[\\/]+$/, '')) &&
        !visible.has(hit.absolutePath) &&
        (!needle || hit.relativePath.toLowerCase().includes(needle))
    )
    .map((hit) => ({
      hit,
      label: hit.relativePath.slice(hit.relativePath.lastIndexOf('/') + 1) || hit.relativePath,
      prefix:
        needle &&
        (hit.relativePath.toLowerCase().startsWith(needle) ||
          hit.relativePath.toLowerCase().includes(`/${needle}`))
          ? 0
          : 1
    }))
    .sort(
      (a, b) =>
        a.prefix - b.prefix ||
        a.hit.relativePath.length - b.hit.relativePath.length ||
        a.hit.relativePath.localeCompare(b.hit.relativePath)
    )
    .slice(0, REFERENCE_GROUP_LIMIT)
    .map(({ hit, label }) => ({
      kind: 'file' as const,
      id: hit.absolutePath,
      label,
      detail: referenceRelativePath(hit.absolutePath, base),
      reference: referenceRelativePath(hit.absolutePath, base)
    }))
}

export function referenceChatOptions(
  sessions: readonly SessionInfo[],
  query: string,
  excludeId: string | null
): ReferenceChatOption[] {
  const needle = query.trim().toLowerCase()
  return sessions
    .filter((session) => session.id !== excludeId)
    .map((session) => ({
      session,
      title: session.name?.trim() || session.firstMessage.trim() || session.id
    }))
    .filter(
      ({ session, title }) =>
        !needle || title.toLowerCase().includes(needle) || session.id.toLowerCase().includes(needle)
    )
    .sort(
      (a, b) =>
        Number(Boolean(needle) && b.title.toLowerCase().startsWith(needle)) -
          Number(Boolean(needle) && a.title.toLowerCase().startsWith(needle)) ||
        b.session.modified.localeCompare(a.session.modified)
    )
    .map(({ session, title }) => ({
      kind: 'chat' as const,
      id: session.id,
      label: title,
      // Every project's chats are listed, so the row shows which project it came from.
      detail: session.cwd,
      path: session.path
    }))
}
