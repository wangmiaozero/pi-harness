/**
 * Zod schemas for Agent Workspace IPC. Renderer is untrusted.
 */

import { z } from 'zod'
import { isWindowsAbsolutePath } from '../workspace/paths'
import { TOOL_PRESET_VALUES } from '../workspace/tool-presets'
import { PERMISSION_MODES } from '../workspace/permission-mode'
import { PI_THINKING_LEVELS } from '../constants/index'
import {
  isBase64ImageWithinLimits,
  MAX_ATTACHED_IMAGE_BASE64_LENGTH,
  MAX_ATTACHED_IMAGES
} from '../workspace/image-attachments'
import { TEXT_EDIT_MAX_BYTES } from '../workspace/file-types'
import { GIT_COMMIT_MESSAGE_MAX_LENGTH } from '../workspace/git-commit'
import { chatGptVerifySchema } from './ipc'
import { isProjectReferencePath, MAX_PROJECT_REFERENCES } from '../workspace/project-reference'
import { isChatSlashCommandName } from '../workspace/slash-command'

export const sessionIdSchema = z.string().min(1).max(128)

export const workspacePathSchema = z
  .string()
  .min(1)
  .max(4096)
  .refine((s) => !s.includes('\0'), 'no null bytes')

export const cwdSchema = workspacePathSchema

export const thinkingLevelSchema = z.enum(PI_THINKING_LEVELS)

export const toolPresetSchema = z.enum(TOOL_PRESET_VALUES)

export const toolNamesSchema = z.array(z.string().min(1).max(128)).max(256)
export const customToolNamesSchema = z
  .array(
    z
      .string()
      .min(1)
      .max(128)
      .refine(
        (name) =>
          !/\s/u.test(name) && [...name].every((char) => char >= ' ' && char.charCodeAt(0) !== 127),
        'invalid tool name'
      )
  )
  .max(256)

export const agentImageSchema = z.object({
  type: z.literal('image'),
  data: z
    .string()
    .min(1)
    .max(MAX_ATTACHED_IMAGE_BASE64_LENGTH)
    .refine((data) => isBase64ImageWithinLimits({ data, mimeType: 'image/unknown' }), {
      message: 'invalid or oversized base64 image'
    }),
  mimeType: z.string().min(1).max(128).startsWith('image/')
})

export const startAgentSessionSchema = z
  .object({
    sessionId: sessionIdSchema.optional(),
    cwd: cwdSchema.optional(),
    message: z.string().max(200_000).optional(),
    toolNames: toolNamesSchema.optional(),
    customToolNames: customToolNamesSchema.optional(),
    provider: z.string().min(1).max(128).optional(),
    modelId: z.string().min(1).max(256).optional(),
    thinkingLevel: thinkingLevelSchema.optional(),
    permissionMode: z.enum(PERMISSION_MODES).optional(),
    chatGptDefault: chatGptVerifySchema.optional()
  })
  .refine(
    ({ toolNames, customToolNames, sessionId }) =>
      customToolNames === undefined || (!!sessionId && toolNames === undefined),
    'Custom tools require an existing session and a single tool selection'
  )
  .refine(
    ({ chatGptDefault, sessionId, cwd, provider, modelId }) =>
      !chatGptDefault || (!!cwd && !sessionId && !provider && !modelId),
    'ChatGPT default routing is only available for a new session'
  )

const projectReferenceKindSchema = z.enum(['file', 'directory'])
const projectReferenceSchema = z.strictObject({
  kind: projectReferenceKindSchema,
  path: z.string().refine(isProjectReferencePath, 'Expected a project-relative path')
})

export const projectMentionSearchSchema = z.strictObject({
  cwd: cwdSchema,
  sessionId: sessionIdSchema.optional(),
  query: z
    .string()
    .max(512)
    .refine((value) => !value.includes('\0')),
  kind: projectReferenceKindSchema.optional(),
  newSessionTitle: z.string().min(1).max(256).optional(),
  recent: z.array(projectReferenceSchema).max(MAX_PROJECT_REFERENCES).optional()
})

export const referenceSessionIdSchema = sessionIdSchema.regex(
  /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/
)

const promptReferenceSchema = z.discriminatedUnion('kind', [
  projectReferenceSchema,
  z.strictObject({
    kind: z.literal('session'),
    sessionId: referenceSessionIdSchema
  })
])

export const promptAgentSchema = z
  .object({
    sessionId: sessionIdSchema,
    message: z.string().max(200_000),
    images: z.array(agentImageSchema).max(MAX_ATTACHED_IMAGES).optional(),
    streamingBehavior: z.enum(['steer', 'followUp']).optional(),
    projectReferences: z
      .strictObject({
        cwd: cwdSchema,
        items: z.array(promptReferenceSchema).min(1).max(MAX_PROJECT_REFERENCES)
      })
      .optional()
  })
  .refine((input) => input.message.trim().length > 0 || Boolean(input.images?.length), {
    message: 'message or image is required'
  })

export const agentCommandSchema = z
  .looseObject({
    sessionId: sessionIdSchema,
    type: z.string().min(1).max(64)
  })
  .refine(
    (command) =>
      command.type !== 'set_tools' || toolNamesSchema.safeParse(command.toolNames).success,
    'Invalid tool selection'
  )
  .refine(
    ({ type }) => type !== 'list_slash_commands' && type !== 'run_slash_command',
    'Use the dedicated slash command API'
  )

export const runSlashCommandSchema = z.strictObject({
  sessionId: sessionIdSchema,
  name: z.string().refine(isChatSlashCommandName),
  args: z
    .string()
    .max(32_000)
    .refine((value) => !value.includes('\0'))
})

export const sessionRenameSchema = z.object({
  sessionId: sessionIdSchema,
  name: z.string().min(1).max(256)
})

export const sessionExportSchema = z.object({
  sessionId: sessionIdSchema,
  format: z.enum(['html', 'markdown'])
})

export const projectExportSchema = z.object({
  name: z.string().trim().min(1).max(256),
  sessionIds: z.array(sessionIdSchema).min(1).max(10000),
  format: z.enum(['html', 'markdown'])
})

export const sessionContextSchema = z.object({
  sessionId: sessionIdSchema,
  leafId: z.string().min(1).max(128).nullable().optional()
})

export const fileListSchema = z.object({
  directory: workspacePathSchema
})

export const fileReadSchema = z.object({
  path: workspacePathSchema
})

export const fileWriteSchema = z.object({
  path: workspacePathSchema,
  text: z.string().max(TEXT_EDIT_MAX_BYTES),
  expectedRevision: z.string().length(64),
  overwrite: z.boolean().optional()
})

export const fileUploadSchema = z.object({
  directory: workspacePathSchema,
  fileName: z
    .string()
    .min(1)
    .max(255)
    .refine(
      (name) =>
        name !== '.' &&
        name !== '..' &&
        !name.includes('/') &&
        !name.includes('\\') &&
        !name.includes('\0'),
      'invalid name'
    ),
  dataBase64: z.string().max(35_000_000),
  overwrite: z.boolean().optional()
})

export const gitStatusSchema = z.object({
  cwd: cwdSchema
})

export const gitStatusManySchema = z.object({
  cwds: z.array(cwdSchema).max(64)
})

export const gitDiffSchema = z.object({
  cwd: cwdSchema,
  filePath: workspacePathSchema
})

export const gitPathListSchema = z.object({
  cwd: cwdSchema,
  filePaths: z.array(workspacePathSchema).min(1).max(500)
})

export const gitGenerateCommitMessageSchema = z.object({
  cwd: cwdSchema,
  draft: z.string().max(20_000).optional().default(''),
  model: z
    .object({
      providerKey: z.string().min(1).max(200),
      modelId: z.string().min(1).max(300)
    })
    .nullish()
})

export const gitCommitSchema = z.object({
  cwd: cwdSchema,
  message: z.string().trim().min(1).max(GIT_COMMIT_MESSAGE_MAX_LENGTH)
})

export const gitHistorySchema = z.object({
  cwd: cwdSchema,
  limit: z.number().int().min(1).max(200).optional().default(100)
})

const gitRefSchema = z
  .string()
  .trim()
  .min(1)
  .max(512)
  .refine((value) => !value.startsWith('-') && !/[\0\r\n]/.test(value), 'invalid git ref')

export const gitOverviewSchema = z.object({ cwd: cwdSchema })

export const gitCommitDetailsSchema = z.object({
  cwd: cwdSchema,
  hash: gitRefSchema
})

const gitRelativeFilePathSchema = z
  .string()
  .min(1)
  .max(4096)
  .refine(
    (value) => value.trim().length > 0 && !/[\0\r\n]/.test(value),
    'invalid git file path'
  )

export const gitCommitDiffSchema = z.object({
  cwd: cwdSchema,
  hash: gitRefSchema,
  filePath: gitRelativeFilePathSchema
})

export const gitStashSchema = z.union([
  z.strictObject({
    cwd: cwdSchema,
    action: z.literal('stash'),
    message: z.string().trim().max(500).optional()
  }),
  z.strictObject({
    cwd: cwdSchema,
    action: z.literal('stash-file'),
    filePath: workspacePathSchema.refine(
      (value) =>
        (value.startsWith('/') || isWindowsAbsolutePath(value)) &&
        !value.split(/[\\/]/).includes('..')
    )
  })
])

const otherGitActionSchema = z.object({
  cwd: cwdSchema,
  action: z.enum([
    'fetch',
    'pull',
    'pull-rebase',
    'pull-merge',
    'push',
    'force-push',
    'create-branch',
    'checkout-branch',
    'checkout-remote',
    'checkout-tag',
    'checkout-commit',
    'create-tag',
    'delete-tag',
    'push-tag',
    'stash-pop',
    'stash-apply',
    'stash-drop',
    'merge',
    'rebase',
    'fast-forward',
    'rename-branch',
    'delete-branch',
    'set-upstream',
    'unset-upstream',
    'discard-all'
  ]),
  target: gitRefSchema.optional(),
  name: gitRefSchema.optional(),
  upstream: gitRefSchema.optional(),
  message: z.string().trim().max(500).optional()
})

export const gitActionSchema = z.union([
  gitStashSchema,
  otherGitActionSchema,
  z.object({
    cwd: cwdSchema,
    action: z.literal('discard-file'),
    target: gitRelativeFilePathSchema
  }),
  gitCommitSchema.extend({
    action: z.literal('amend-commit'),
    expectedHead: z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)
  })
])

export const gitFileHistorySchema = z.object({
  cwd: cwdSchema,
  filePath: gitRelativeFilePathSchema,
  limit: z.number().int().min(1).max(500).optional().default(100)
})

export const gitBranchContextMenuSchema = z.object({
  locale: z.enum(['zh-CN', 'en-US']).optional().default('en-US'),
  branchName: gitRefSchema,
  branchType: z.enum(['local', 'remote']),
  current: z.boolean(),
  upstream: gitRefSchema.nullable(),
  upstreamChoices: z.array(gitRefSchema).max(200)
})

export const worktreeListSchema = z.object({
  cwd: cwdSchema
})

export const worktreeCreateSchema = z.object({
  cwd: cwdSchema,
  branch: z
    .string()
    .min(1)
    .max(256)
    .refine((s) => !s.includes('\0'), 'no null bytes')
})

export const worktreeRemoveSchema = z.object({
  cwd: cwdSchema,
  worktreePath: workspacePathSchema,
  force: z.boolean().optional()
})

export const allowRootSchema = z.object({
  root: workspacePathSchema
})

export const missingRootsSchema = z.object({
  roots: z.array(workspacePathSchema).max(500)
})

export const sessionContextMenuSchema = z.object({
  sessionId: sessionIdSchema,
  isWorktree: z.boolean().optional(),
  isPinned: z.boolean().optional(),
  locale: z.enum(['zh-CN', 'en-US']).optional()
})

export const projectContextMenuSchema = z.object({
  projectKey: z.string().min(1).max(4096),
  projectRoot: workspacePathSchema,
  isPinned: z.boolean().optional(),
  locale: z.enum(['zh-CN', 'en-US']).optional()
})

export const sessionFolderContextMenuSchema = z.object({
  locale: z.enum(['zh-CN', 'en-US']).optional()
})

export const workspaceFolderRoleSchema = z.enum(['main', 'reference', 'dependency', 'docs'])

export const workspaceFolderInputSchema = z.object({
  path: workspacePathSchema,
  resolvedPath: workspacePathSchema.optional(),
  name: z.string().min(1).max(256).optional(),
  role: workspaceFolderRoleSchema.optional(),
  readonly: z.boolean().optional()
})

export const workspaceSyncSchema = z.object({
  workspaceFile: workspacePathSchema.nullable().optional(),
  folders: z.array(workspaceFolderInputSchema).max(64),
  settings: z.record(z.string(), z.unknown()).optional()
})

export const workspaceOpenFileSchema = z.object({
  path: workspacePathSchema
})

export const workspaceSaveSchema = z.object({
  path: workspacePathSchema.optional(),
  folders: z.array(workspaceFolderInputSchema).max(64),
  settings: z.record(z.string(), z.unknown()).optional(),
  workspaceFile: workspacePathSchema.nullable().optional()
})

export const workspaceSearchSchema = z.object({
  query: z.string().min(1).max(512),
  scope: z.enum(['workspace', 'main', 'folder']).default('workspace'),
  folderId: z.string().min(1).max(4096).optional()
})

export const workspaceOpenTerminalSchema = z.object({
  directory: workspacePathSchema
})

export const workspaceRelocateFolderSchema = z.object({
  folderId: z.string().min(1).max(4096),
  path: workspacePathSchema
})

export const workspaceBindSessionSchema = z.object({
  sessionId: sessionIdSchema,
  workspaceId: z.string().min(1).max(4096),
  mainFolderId: z.string().min(1).max(4096).optional(),
  folders: z
    .array(
      z.object({
        id: z.string().min(1).max(4096),
        path: workspacePathSchema,
        role: workspaceFolderRoleSchema,
        readonly: z.boolean().optional()
      })
    )
    .min(1)
    .max(64)
})

export const workspaceSessionIdSchema = z.object({
  sessionId: sessionIdSchema
})

export const sessionCleanupScopeSchema = z.enum([
  'current-project',
  'older-30d',
  'older-90d',
  'all'
])

export const sessionCleanupPreviewSchema = z
  .object({
    scope: sessionCleanupScopeSchema,
    projectKey: z.string().min(1).max(4096).optional(),
    keepPinned: z.boolean().optional(),
    pinnedSessionIds: z.array(sessionIdSchema).max(10_000).optional()
  })
  .refine((input) => input.scope !== 'current-project' || Boolean(input.projectKey), {
    message: 'projectKey is required for current-project scope'
  })

export const sessionCleanupExecuteSchema = z.object({
  previewToken: z
    .string()
    .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'invalid token')
})
