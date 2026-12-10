import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useMediaSessions } from './store'

describe('media sessions', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('creates the first session on demand and reuses it', () => {
    const sessions = useMediaSessions()
    const id = sessions.ensure('image')
    expect(sessions.list('image')).toHaveLength(1)
    expect(sessions.active.image).toBe(id)
    expect(sessions.ensure('image')).toBe(id)
  })

  it('keeps image and video sessions apart', () => {
    const sessions = useMediaSessions()
    const image = sessions.create('image')
    const video = sessions.create('video')
    expect(sessions.list('image').map((session) => session.id)).toEqual([image.id])
    expect(sessions.list('video').map((session) => session.id)).toEqual([video.id])
    expect(sessions.active.image).toBe(image.id)
    expect(sessions.active.video).toBe(video.id)
  })

  it('keeps a deleted session\'s items out of the remaining sessions', () => {
    const sessions = useMediaSessions()
    const first = sessions.create('video')
    const second = sessions.create('video')
    expect(sessions.ownerOf('video', second.id)).toBe(second.id)

    sessions.remove(second.id)
    expect(sessions.list('video').map((session) => session.id)).toEqual([first.id])
    // Deleting a session must not move its turns into another session.
    expect(sessions.ownerOf('video', second.id)).toBeNull()
    // Records written before sessions existed still belong to the oldest one.
    expect(sessions.ownerOf('video', undefined)).toBe(first.id)
    expect(sessions.ownerOf('video', null)).toBe(first.id)
    expect(sessions.ownerOf('video', '')).toBe(first.id)
  })

  it('does not carry a deleted session into a session created after it', () => {
    const sessions = useMediaSessions()
    const old = sessions.create('image')
    const fresh = sessions.create('image')
    expect(sessions.active.image).toBe(fresh.id)

    sessions.remove(old.id)
    expect(sessions.list('image').map((session) => session.id)).toEqual([fresh.id])
    expect(sessions.ownerOf('image', old.id)).toBeNull()
  })

  it('clears every session of one kind and keeps the other kind', () => {
    const sessions = useMediaSessions()
    sessions.create('image')
    sessions.create('image')
    const video = sessions.create('video')

    sessions.clear('image')
    expect(sessions.list('image')).toEqual([])
    expect(sessions.active.image).toBeUndefined()
    expect(sessions.list('video').map((session) => session.id)).toEqual([video.id])
    expect(sessions.active.video).toBe(video.id)

    setActivePinia(createPinia())
    const restored = useMediaSessions()
    expect(restored.list('image')).toEqual([])
    expect(restored.active.image).toBeUndefined()
    expect(restored.list('video')).toHaveLength(1)
  })

  it('renames a session and ignores an empty name', () => {
    const sessions = useMediaSessions()
    const session = sessions.create('image')
    sessions.rename(session.id, '  Harbour shots  ')
    expect(sessions.list('image')[0]!.name).toBe('Harbour shots')
    sessions.rename(session.id, '   ')
    expect(sessions.list('image')[0]!.name).toBe('Harbour shots')
  })

  it('persists sessions and the active choice', () => {
    const sessions = useMediaSessions()
    const first = sessions.create('image')
    const second = sessions.create('image')
    sessions.select('image', first.id)
    expect(second.id).not.toBe(first.id)

    setActivePinia(createPinia())
    const restored = useMediaSessions()
    expect(restored.list('image')).toHaveLength(2)
    expect(restored.active.image).toBe(first.id)
  })
})
