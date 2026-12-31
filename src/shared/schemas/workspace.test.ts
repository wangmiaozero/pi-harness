import { describe, expect, it } from 'vitest'
import {
  gitActionSchema,
  gitCommitDiffSchema,
  gitFileHistorySchema,
  sessionCleanupExecuteSchema,
  sessionCleanupPreviewSchema,
  startAgentSessionSchema
} from './workspace'

it('preserves leading and trailing whitespace in Git file path schemas', () => {
  const cwd = '/repo'
  for (const filePath of [' [ab].ts', 'a.ts ']) {
    expect(
      gitActionSchema.parse({ cwd, action: 'discard-file', target: filePath })
    ).toMatchObject({ target: filePath })
    expect(gitCommitDiffSchema.parse({ cwd, hash: 'HEAD', filePath })).toMatchObject({ filePath })
    expect(gitFileHistorySchema.parse({ cwd, filePath })).toMatchObject({ filePath })
  }
  for (const bad of ['', '   ', 'a\0b', 'a\rb', 'a\nb', 'x'.repeat(4097)]) {
    expect(
      gitActionSchema.safeParse({ cwd, action: 'discard-file', target: bad }).success
    ).toBe(false)
    expect(gitCommitDiffSchema.safeParse({ cwd, hash: 'HEAD', filePath: bad }).success).toBe(false)
    expect(gitFileHistorySchema.safeParse({ cwd, filePath: bad }).success).toBe(false)
  }
})

it('preserves literal stash paths and rejects ambiguous requests before stripping fields', () => {
  const cwd = '/repo'
  const file = { cwd, action: 'stash-file', filePath: '/repo/-[1] 文 ' }
  expect(gitActionSchema.parse(file)).toEqual(file)
  expect(gitActionSchema.parse({ cwd, action: 'stash', message: ' all ' })).toMatchObject({
    message: 'all'
  })
  for (const request of [
    { cwd, action: 'stash-file' },
    ...['', ' ', 'relative', '/repo/../other', '/bad\0file'].map((filePath) => ({
      ...file,
      filePath
    })),
    { ...file, target: 'other' },
    { ...file, message: 'other' },
    { ...file, paths: [] },
    { ...file, action: 'stash' },
    { cwd, action: 'stash', target: 'other' },
    { cwd, action: 'stash', target: undefined }
  ]) {
    expect(gitActionSchema.safeParse(request).success).toBe(false)
  }
})

describe('startAgentSessionSchema', () => {
  it('passes the selected permission mode through to the agent runtime', () => {
    // Regression: the IPC boundary silently stripped permissionMode, so every
    // session started without the selected mode and the workspace write guard
    // was relaxed for all callers.
    const parsed = startAgentSessionSchema.safeParse({
      cwd: '/tmp/workspace',
      permissionMode: 'ask'
    })
    expect(parsed.success).toBe(true)
    if (parsed.success) expect(parsed.data.permissionMode).toBe('ask')
  })

  it('restores an exact custom selection only for an existing session', () => {
    const input = { sessionId: 'session-1', customToolNames: ['read', 'plugin_echo'] }
    expect(startAgentSessionSchema.parse(input)).toEqual(input)
    expect(startAgentSessionSchema.safeParse({ cwd: '/tmp', customToolNames: [] }).success).toBe(
      false
    )
    expect(startAgentSessionSchema.safeParse({ ...input, toolNames: ['read'] }).success).toBe(false)
  })

  it('leaves the permission mode undefined when the caller did not choose one', () => {
    const parsed = startAgentSessionSchema.safeParse({ cwd: '/tmp/workspace' })
    expect(parsed.success).toBe(true)
    if (parsed.success) expect(parsed.data.permissionMode).toBeUndefined()
  })
})

describe('sessionCleanupPreviewSchema', () => {
  it('requires a project key for the current-project scope', () => {
    const missing = sessionCleanupPreviewSchema.safeParse({ scope: 'current-project' })
    expect(missing.success).toBe(false)
    const present = sessionCleanupPreviewSchema.safeParse({
      scope: 'current-project',
      projectKey: 'p'
    })
    expect(present.success).toBe(true)
  })

  it('accepts known scopes and optional protection options', () => {
    const parsed = sessionCleanupPreviewSchema.safeParse({
      scope: 'older-30d',
      keepPinned: true,
      pinnedSessionIds: ['s1']
    })
    expect(parsed.success).toBe(true)
    const unknown = sessionCleanupPreviewSchema.safeParse({ scope: 'everything' })
    expect(unknown.success).toBe(false)
  })

  it('caps the pinned session list size', () => {
    const parsed = sessionCleanupPreviewSchema.safeParse({
      scope: 'all',
      pinnedSessionIds: Array.from({ length: 10_001 }, (_, i) => `s${i}`)
    })
    expect(parsed.success).toBe(false)
  })
})

describe('sessionCleanupExecuteSchema', () => {
  it('only accepts UUID-shaped preview tokens', () => {
    expect(
      sessionCleanupExecuteSchema.safeParse({
        previewToken: 'd3b07384-d9a0-4f9c-8a5e-6b1c2d4e5f60'
      }).success
    ).toBe(true)
    expect(sessionCleanupExecuteSchema.safeParse({ previewToken: '../etc/passwd' }).success).toBe(
      false
    )
    expect(sessionCleanupExecuteSchema.safeParse({ previewToken: '' }).success).toBe(false)
  })
})
