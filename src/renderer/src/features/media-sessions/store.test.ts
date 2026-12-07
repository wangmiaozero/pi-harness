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

  it('attributes items of a deleted session to the oldest remaining one', () => {
    const sessions = useMediaSessions()
    const first = sessions.create('video')
    const second = sessions.create('video')
    expect(sessions.ownerOf('video', second.id)).toBe(second.id)

    sessions.remove(second.id)
    expect(sessions.list('video').map((session) => session.id)).toEqual([first.id])
    expect(sessions.ownerOf('video', second.id)).toBe(first.id)
    expect(sessions.ownerOf('video', undefined)).toBe(first.id)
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
