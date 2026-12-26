// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { projectReferenceToken } from '@shared/workspace/project-reference'
import {
  findActiveMention,
  reconcileReferences,
  referencesInText,
  rememberProjectMention,
  recentProjectMentions,
  saveReferenceDraft,
  restoreReferenceDrafts,
  type DraftProjectReference
} from './composer-mention'
import { resolveSkillMention } from './skill-invocation'

afterEach(() => localStorage.clear())

describe('composer references', () => {
  it('reads the query at the caret without consuming the surrounding sentence', () => {
    const text = 'Check @src/renderer/ for regressions'
    expect(findActiveMention(text, 14)).toEqual({ start: 6, end: 20, query: 'src/ren' })
    expect(findActiveMention('Check @src\\main\\', 16)?.query).toBe('src\\main\\')
    expect(findActiveMention('@"设计 文档"', 7)?.query).toBe('设计 文档')
    expect(findActiveMention('@', 1)).toEqual({ start: 0, end: 1, query: '' })
  })

  it.each(['alice@example.org', 'Start @@', '@alice@example.org'])(
    'leaves %s as plain text',
    (text) => expect(findActiveMention(text, text.length)).toBeNull()
  )

  it('shifts multiple selected paths as text changes and drops only the edited reference', () => {
    const first: DraftProjectReference = { kind: 'file', path: 'src/我的 文件.ts', start: 6 }
    const second: DraftProjectReference = { kind: 'directory', path: 'src/main', start: 0 }
    const file = projectReferenceToken(first)
    const folder = projectReferenceToken(second)
    const text = `Check ${file} and ${folder} today`
    second.start = text.indexOf(folder)
    const next = `Please ${text}`
    const moved = reconcileReferences([first, second], text, next)
    expect(moved.map((item) => item.start)).toEqual([first.start + 7, second.start + 7])
    expect(reconcileReferences(moved, next, next.replace('我的', '另一份'))).toEqual([
      { ...second, start: second.start + 8 }
    ])
    expect(referencesInText([first, second], text + ` ${file}`)).toHaveLength(2)
  })

  it('does not invoke a skill whose spelling occurs inside a selected path', () => {
    const file = projectReferenceToken({ kind: 'file', path: 'Notes @review today.md' })
    const range = [{ start: 0, end: file.length }]
    expect(resolveSkillMention(file, ['review'], range)).toBeNull()
    expect(resolveSkillMention(`${file} @review`, ['review'], range)?.runtimeText).toBe(
      `/skill:review ${file}`
    )
  })

  it('keeps recent resources deduplicated and restores only the recorded draft and project', () => {
    const cwd = '/project'
    const path = 'src/file.ts'
    const entry = { kind: 'file', path } as const
    const text = `Review @${path}`
    rememberProjectMention(cwd, entry)
    rememberProjectMention(cwd, { kind: 'skill', name: 'review' })
    rememberProjectMention(cwd, entry)
    expect(recentProjectMentions(cwd)).toEqual([entry, { kind: 'skill', name: 'review' }])
    expect(recentProjectMentions('/other')).toEqual([])
    const snapshot = { cwd, text, skill: 'review', references: [{ ...entry, start: 7 }] }
    saveReferenceDraft('session-id', snapshot)
    expect(restoreReferenceDrafts()).toEqual({ 'session-id': snapshot })
    saveReferenceDraft('session-id', { ...snapshot, text: 'Changed' })
    expect(restoreReferenceDrafts()).toEqual({})
  })

  it('restores history references by their selected IDs even when their titles coincide', () => {
    const first = { kind: 'session', sessionId: 'one', title: 'Shared title', start: 0 } as const
    const second = { ...first, sessionId: 'two', start: 16 }
    const text = '@"Shared title" @"Shared title"'
    const snapshot = { cwd: '/project', text, skill: null, references: [first, second] }
    saveReferenceDraft('one-project', snapshot)
    expect(restoreReferenceDrafts()).toEqual({ 'one-project': snapshot })
    expect(reconcileReferences([first, second], text, '@"Shared title"')).toEqual([first])
    expect(referencesInText([], text)).toEqual([])
  })
})
