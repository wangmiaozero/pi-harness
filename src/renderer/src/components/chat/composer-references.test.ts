import { describe, expect, it } from 'vitest'
import type { FileSearchHit, FileTreeEntry, SessionInfo } from '@shared/types/workspace'
import {
  enterReferenceDirectory,
  findActiveChatReferenceMention,
  findActiveReferenceMention,
  joinReferencePath,
  normalizeReferenceDirectory,
  referenceChatOptions,
  referenceMatchOptions,
  referencePathOptions,
  referenceRelativePath,
  removeReferenceMention,
  replaceReferenceMention,
  splitReferenceQuery
} from './composer-references'

const base = '/work/project'

function entry(name: string, isDirectory = false): FileTreeEntry {
  return { name, path: `${base}/${name}`, isDirectory }
}

function hit(absolutePath: string): FileSearchHit {
  return {
    workspaceFolderId: 'folder-1',
    workspaceFolderName: 'project',
    relativePath: absolutePath.slice(base.length + 1),
    absolutePath
  }
}

function session(id: string, name: string, modified: string): SessionInfo {
  return {
    path: `/sessions/${id}.jsonl`,
    id,
    cwd: base,
    name,
    created: modified,
    modified,
    messageCount: 4,
    firstMessage: name
  }
}

describe('composer references', () => {
  it('finds the mention at the caret without matching email addresses', () => {
    expect(findActiveReferenceMention('review @src/ma', 14)).toEqual({
      start: 7,
      end: 14,
      query: 'src/ma'
    })
    expect(findActiveReferenceMention('@', 1)).toEqual({ start: 0, end: 1, query: '' })
    expect(findActiveReferenceMention('dev@example', 11)).toBeNull()
    expect(findActiveReferenceMention('review @src/ma more', 12)).toEqual({
      start: 7,
      end: 14,
      query: 'src/'
    })
  })

  it('finds the chat mention at the caret only for #', () => {
    expect(findActiveChatReferenceMention('continue #pars', 14)).toEqual({
      start: 9,
      end: 14,
      query: 'pars'
    })
    expect(findActiveChatReferenceMention('#', 1)).toEqual({ start: 0, end: 1, query: '' })
    expect(findActiveChatReferenceMention('issue#42', 8)).toBeNull()
    expect(findActiveChatReferenceMention('review @src/ma', 14)).toBeNull()
    expect(findActiveReferenceMention('continue #pars', 14)).toBeNull()
  })

  it('splits a typed path into the folder to list and the leaf to filter for', () => {
    expect(splitReferenceQuery('')).toEqual({ dirPart: '', leaf: '' })
    expect(splitReferenceQuery('src')).toEqual({ dirPart: '', leaf: 'src' })
    expect(splitReferenceQuery('src/')).toEqual({ dirPart: 'src', leaf: '' })
    expect(splitReferenceQuery('src/main/ap')).toEqual({ dirPart: 'src/main', leaf: 'ap' })
  })

  it('joins and relativizes paths for the host separator', () => {
    expect(joinReferencePath('/work/project', '')).toBe('/work/project')
    expect(joinReferencePath('/work/project/', 'src/main')).toBe('/work/project/src/main')
    expect(joinReferencePath('C:\\project', 'src/main')).toBe('C:\\project\\src\\main')
    expect(referenceRelativePath('/work/project/src/app.ts', '/work/project')).toBe('src/app.ts')
    expect(referenceRelativePath('C:\\project\\src\\app.ts', 'C:\\project')).toBe('src/app.ts')
    expect(normalizeReferenceDirectory('/../src/./main//')).toBe('src/main')
  })

  it('replaces the mention with the referenced path and keeps folders navigable', () => {
    const mention = findActiveReferenceMention('review @src/ma', 14)!
    expect(replaceReferenceMention('review @src/ma', mention, 'src/main/app.ts')).toEqual({
      text: 'review @src/main/app.ts ',
      cursor: 24
    })
    expect(replaceReferenceMention('review @src/ma now', mention, 'src/app.ts')).toEqual({
      text: 'review @src/app.ts now',
      cursor: 18
    })
    expect(enterReferenceDirectory('review @src/ma now', mention, 'src/main')).toEqual({
      text: 'review @src/main/ now',
      cursor: 17
    })
    expect(enterReferenceDirectory('@src', findActiveReferenceMention('@src', 4)!, 'lib/')).toEqual(
      {
        text: '@lib/',
        cursor: 5
      }
    )
  })

  it('removes a selected mention while keeping the surrounding prompt readable', () => {
    expect(
      removeReferenceMention('review with @someone carefully', {
        start: 12,
        end: 20,
        query: 'someone'
      })
    ).toEqual({ text: 'review with carefully', cursor: 12 })
  })

  it('lists folders before files and filters the current level by the typed leaf', () => {
    const entries = [entry('app.ts'), entry('docs', true), entry('src', true), entry('api.ts')]
    expect(referencePathOptions(entries, { base, leaf: '' })).toEqual([
      expect.objectContaining({
        kind: 'directory',
        label: 'docs',
        detail: 'docs/',
        reference: 'docs'
      }),
      expect.objectContaining({
        kind: 'directory',
        label: 'src',
        detail: 'src/',
        reference: 'src'
      }),
      expect.objectContaining({
        kind: 'file',
        label: 'api.ts',
        detail: 'api.ts',
        reference: 'api.ts'
      }),
      expect.objectContaining({
        kind: 'file',
        label: 'app.ts',
        detail: 'app.ts',
        reference: 'app.ts'
      })
    ])
    expect(
      referencePathOptions(entries, { base, leaf: 'ap' }).map((option) => option.label)
    ).toEqual(['api.ts', 'app.ts'])
    expect(referencePathOptions(entries, { base, leaf: 'src' })).toEqual([
      expect.objectContaining({ kind: 'directory', label: 'src' })
    ])
  })

  it('lists every entry of a level instead of truncating it', () => {
    const entries = Array.from({ length: 14 }, (_, index) =>
      entry(`module-${index}.ts`, index === 0)
    )
    expect(referencePathOptions(entries, { base, leaf: '' })).toHaveLength(14)
  })

  it('lists deeper matches outside the level on screen', () => {
    const options = referenceMatchOptions(
      [hit('/work/project/src/main/app.ts'), hit('/work/project/README.md')],
      { base, leaf: 'app', shown: [] }
    )
    expect(options).toEqual([
      expect.objectContaining({
        kind: 'file',
        label: 'app.ts',
        detail: 'src/main/app.ts'
      })
    ])
    expect(
      referenceMatchOptions([hit('/work/project/src/main/app.ts')], {
        base,
        leaf: 'app',
        shown: ['/work/project/src/main/app.ts']
      })
    ).toEqual([])
    expect(
      referenceMatchOptions([hit('/elsewhere/app.ts')], { base, leaf: 'app', shown: [] })
    ).toEqual([])
  })

  it('lists recent chats first and skips the open conversation', () => {
    const options = referenceChatOptions(
      [
        session('old', 'Parser rewrite', '2026-01-01T00:00:00.000Z'),
        session('new', 'Pinned plan', '2026-02-01T00:00:00.000Z'),
        session('current', 'Open chat', '2026-03-01T00:00:00.000Z')
      ],
      '',
      'current'
    )
    expect(options.map((option) => option.id)).toEqual(['new', 'old'])
    expect(options[0]).toMatchObject({
      kind: 'chat',
      label: 'Pinned plan',
      detail: base,
      path: '/sessions/new.jsonl'
    })
  })

  it('lists chats from every project instead of truncating them', () => {
    const sessions = Array.from({ length: 12 }, (_, index) =>
      session(
        `chat-${index}`,
        `Chat ${index}`,
        `2026-02-${String(index + 1).padStart(2, '0')}T00:00:00.000Z`
      )
    )
    expect(referenceChatOptions(sessions, '', null)).toHaveLength(12)
  })

  it('filters chats by title and keeps prefix matches first', () => {
    const options = referenceChatOptions(
      [
        session('a', 'Rewrite the composer', '2026-01-01T00:00:00.000Z'),
        session('b', 'Composer polish', '2026-01-02T00:00:00.000Z')
      ],
      'composer',
      null
    )
    expect(options.map((option) => option.label)).toEqual([
      'Composer polish',
      'Rewrite the composer'
    ])
  })
})
