/**
 * Media sessions (images / videos) — separate from the Home sidebar's chat
 * sessions.
 *
 * A media session groups the files generated in one working context. The list
 * is Pi-Harness UI state, so it lives in localStorage like the workspace
 * snapshot; generated files and task records stay where they are. Records
 * written before sessions existed belong to the oldest session of their kind,
 * so nothing becomes unreachable. Items of a deleted session belong to no
 * session: they stay on disk but are not shown under another session's gallery
 * or timeline.
 */

import { ref } from 'vue'
import { defineStore } from 'pinia'
import { i18n } from '@renderer/i18n'

export type MediaSessionKind = 'image' | 'video'

export interface MediaSession {
  id: string
  kind: MediaSessionKind
  name: string
  createdAt: number
}

interface MediaSessionsSnapshot {
  sessions: MediaSession[]
  active: Partial<Record<MediaSessionKind, string>>
}

const STORAGE_KEY = 'pi-harness.media-sessions.v1'
const MAX_SESSIONS_PER_KIND = 50
const MAX_NAME_LENGTH = 120

function readSnapshot(): MediaSessionsSnapshot {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { sessions: [], active: {} }
    const parsed = JSON.parse(raw) as Partial<MediaSessionsSnapshot>
    const sessions = Array.isArray(parsed.sessions) ? parsed.sessions : []
    return {
      sessions: normalizeSessions(sessions),
      active: {
        image: typeof parsed.active?.image === 'string' ? parsed.active.image : undefined,
        video: typeof parsed.active?.video === 'string' ? parsed.active.video : undefined
      }
    }
  } catch {
    return { sessions: [], active: {} }
  }
}

function normalizeSessions(value: unknown): MediaSession[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const sessions: MediaSession[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue
    const record = entry as Partial<MediaSession>
    const id = typeof record.id === 'string' ? record.id.trim() : ''
    const kind = record.kind === 'image' || record.kind === 'video' ? record.kind : null
    if (!id || !kind || seen.has(id)) continue
    seen.add(id)
    sessions.push({
      id,
      kind,
      name: typeof record.name === 'string' ? record.name.slice(0, MAX_NAME_LENGTH) : '',
      createdAt: typeof record.createdAt === 'number' ? record.createdAt : Date.now()
    })
  }
  return sessions
}

export const useMediaSessions = defineStore('media-sessions', () => {
  const snapshot = readSnapshot()
  const sessions = ref<MediaSession[]>(snapshot.sessions)
  const active = ref<Partial<Record<MediaSessionKind, string>>>(snapshot.active)

  function persist(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ sessions: sessions.value, active: active.value }))
    } catch {
      /* a full localStorage must not break generation */
    }
  }

  function list(kind: MediaSessionKind): MediaSession[] {
    return sessions.value
      .filter((session) => session.kind === kind)
      .sort((a, b) => a.createdAt - b.createdAt)
  }

  function oldestId(kind: MediaSessionKind): string | null {
    return list(kind)[0]?.id ?? null
  }

  function nextName(kind: MediaSessionKind): string {
    return i18n.global.t('mediaSidebar.sessionName', { n: list(kind).length + 1 })
  }

  function create(kind: MediaSessionKind, name = nextName(kind)): MediaSession {
    const session: MediaSession = {
      id: crypto.randomUUID(),
      kind,
      name: name.slice(0, MAX_NAME_LENGTH),
      createdAt: Date.now()
    }
    const kindSessions = [...list(kind), session]
    // Keep the list bounded; dropping the oldest also hides its items, since
    // `ownerOf` only maps items to a session that still exists.
    const dropped = kindSessions.slice(0, Math.max(0, kindSessions.length - MAX_SESSIONS_PER_KIND))
    const droppedIds = new Set(dropped.map((entry) => entry.id))
    sessions.value = [
      ...sessions.value.filter((entry) => !droppedIds.has(entry.id)),
      session
    ]
    active.value = { ...active.value, [kind]: session.id }
    if (droppedIds.size) {
      const current = active.value[kind]
      if (current && droppedIds.has(current)) active.value = { ...active.value, [kind]: session.id }
    }
    persist()
    return session
  }

  /** Create the first session on demand so a fresh install still has a target. */
  function ensure(kind: MediaSessionKind): string {
    const current = active.value[kind]
    if (current && list(kind).some((session) => session.id === current)) return current
    const existing = oldestId(kind)
    if (existing) {
      active.value = { ...active.value, [kind]: existing }
      persist()
      return existing
    }
    return create(kind).id
  }

  function select(kind: MediaSessionKind, id: string): void {
    if (!list(kind).some((session) => session.id === id)) return
    active.value = { ...active.value, [kind]: id }
    persist()
  }

  function rename(id: string, name: string): void {
    const trimmed = name.trim().slice(0, MAX_NAME_LENGTH)
    if (!trimmed) return
    sessions.value = sessions.value.map((session) =>
      session.id === id ? { ...session, name: trimmed } : session
    )
    persist()
  }

  function remove(id: string): void {
    const target = sessions.value.find((session) => session.id === id)
    if (!target) return
    sessions.value = sessions.value.filter((session) => session.id !== id)
    const remaining = list(target.kind)
    active.value = {
      ...active.value,
      [target.kind]: active.value[target.kind] === id ? (remaining[0]?.id ?? null) : active.value[target.kind]
    }
    persist()
  }

  /** Removes every session of one kind; its items stay on disk but are no longer shown. */
  function clear(kind: MediaSessionKind): void {
    const removed = new Set(list(kind).map((session) => session.id))
    if (!removed.size) return
    sessions.value = sessions.value.filter((session) => !removed.has(session.id))
    const nextActive = { ...active.value }
    delete nextActive[kind]
    active.value = nextActive
    persist()
  }

  /**
   * Resolves the session an item is shown under. A record with no session was
   * written before sessions existed and belongs to the oldest one; a record
   * whose session was deleted belongs to no session, so deleting a session
   * never moves its items into the new session created before or after it.
   */
  function ownerOf(kind: MediaSessionKind, sessionId: string | null | undefined): string | null {
    const kindSessions = list(kind)
    if (!kindSessions.length) return null
    if (!sessionId) return kindSessions[0]!.id
    return kindSessions.some((session) => session.id === sessionId) ? sessionId : null
  }

  return { sessions, active, list, create, ensure, select, rename, remove, clear, ownerOf }
})
