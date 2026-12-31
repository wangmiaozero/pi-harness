/**
 * Agent Workspace domain types.
 *
 * Session files stay in Pi's native JSONL format under ~/.pi/agent/sessions/.
 * These types describe the IPC/UI view of that data — they are not a new
 * on-disk format.
 */

export type { ToolPreset, ToolEntry } from '../workspace/tool-presets'

export type AgentRuntimeStatus =
  'idle' | 'starting' | 'running' | 'compacting' | 'aborting' | 'error'

export interface SessionHeader {
  type: 'session'
  version?: number
  id: string
  timestamp: string
  cwd: string
  parentSession?: string
  [key: string]: unknown
}

export interface SessionEntryBase {
  type: string
  id: string
  parentId: string | null
  timestamp: string
}

export interface TextContent {
  type: 'text'
  text: string
}

export interface ImageContent {
  type: 'image'
  data: string
  mimeType: string
}

export interface ThinkingContent {
  type: 'thinking'
  thinking: string
  deferred?: boolean
}

export interface ToolCallContent {
  type: 'toolCall'
  toolCallId: string
  toolName: string
  input: Record<string, unknown>
  rawInput?: string
}

export type AssistantContentBlock = TextContent | ImageContent | ThinkingContent | ToolCallContent

export interface UserMessage {
  role: 'user'
  content: string | (TextContent | ImageContent)[]
  timestamp?: number
}

export interface AssistantMessage {
  role: 'assistant'
  content: AssistantContentBlock[]
  model: string
  provider: string
  stopReason?: string
  errorMessage?: string
  timestamp?: number
  usage?: {
    input: number
    output: number
    cacheRead: number
    cacheWrite: number
    cost: {
      input: number
      output: number
      cacheRead: number
      cacheWrite: number
      total: number
    }
  }
}

export interface ToolResultMessage {
  role: 'toolResult'
  toolCallId: string
  toolName?: string
  content: (TextContent | ImageContent)[]
  isError?: boolean
  details?: unknown
  timestamp?: number
}

export interface CustomMessage {
  role: 'custom'
  customType: string
  content: string | (TextContent | ImageContent)[]
  display: boolean
  details?: unknown
  timestamp?: number
}

export interface BashExecutionMessage {
  role: 'bashExecution'
  command: string
  output: string
  exitCode?: number
  cancelled?: boolean
  truncated?: boolean
  fullOutputPath?: string
  excludeFromContext?: boolean
  timestamp?: number
}

export type AgentMessage =
  UserMessage | AssistantMessage | ToolResultMessage | CustomMessage | BashExecutionMessage

export interface SessionMessageEntry extends SessionEntryBase {
  type: 'message'
  message: AgentMessage
}

export interface CompactionEntry extends SessionEntryBase {
  type: 'compaction'
  summary: string
  firstKeptEntryId: string
  tokensBefore: number
  details?: unknown
  fromHook?: boolean
}

export interface BranchSummaryEntry extends SessionEntryBase {
  type: 'branch_summary'
  fromId: string
  summary: string
  details?: unknown
  fromHook?: boolean
}

export interface CustomMessageEntry extends SessionEntryBase {
  type: 'custom_message'
  customType: string
  content: string | (TextContent | ImageContent)[]
  details?: unknown
  display: boolean
}

export type SessionEntry = SessionEntryBase & Record<string, unknown>

export interface SessionInfo {
  path: string
  id: string
  cwd: string
  name?: string
  created: string
  modified: string
  messageCount: number
  firstMessage: string
  parentSessionId?: string
  projectRoot?: string
  projectKey?: string
  worktreeBranch?: string
  transient?: boolean
}

export interface SessionContext {
  messages: AgentMessage[]
  entryIds: string[]
  entryParents: Record<string, string | null>
  compactedUserInputs?: string[]
  branchSummaryIds?: string[]
  thinkingLevel: string
  model: { provider: string; modelId: string } | null
}

export interface SessionDetail {
  sessionId: string
  filePath: string
  info: SessionInfo | null
  leafId: string | null
  context: SessionContext
  /** Estimated active wall-clock time across the append-only session log. */
  totalActiveMs?: number
}

export interface SessionStats {
  sessionFile?: string
  sessionId: string
  sessionName?: string
  userMessages: number
  assistantMessages: number
  toolCalls: number
  toolResults: number
  totalMessages: number
  tokens: {
    input: number
    output: number
    cacheRead: number
    cacheWrite: number
    total: number
  }
  cost: number
  totalActiveMs?: number
}

export interface ProjectInfo {
  projectRoot: string
  branch: string | null
  isWorktree: boolean
  isTopLevel: boolean
}

export interface SessionProjectGroup {
  projectKey: string
  projectRoot: string
  name: string
  sessions: SessionInfo[]
}

export interface SessionForkNode {
  session: SessionInfo
  children: SessionForkNode[]
}

export interface BranchSiblings {
  ids: string[]
  index: number
}

export interface WorktreeInfo {
  path: string
  branch: string | null
  isMain: boolean
}

export type GitFileStatusKind =
  'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflict'

export interface GitFileStatus {
  filePath: string
  status: GitFileStatusKind
  code: 'M' | 'A' | 'D' | 'R' | 'U' | 'C'
  indexStatus: string
  worktreeStatus: string
}

export interface GitStatusResponse {
  isGitRepository: boolean
  repositoryRoot: string | null
  files: GitFileStatus[]
  additions: number
  deletions: number
  folderId?: string
  folderName?: string
  branch?: string | null
}

export interface GitFileDiffResponse {
  supported: boolean
  status?: GitFileStatusKind
  patch?: string
}

export interface GitCommitInfo {
  hash: string
  parents: string[]
  author: string
  email: string
  authoredAt: string
  refs: string[]
  subject: string
}

export interface GitBranchInfo {
  name: string
  fullName: string
  type: 'local' | 'remote'
  tipHash: string
  upstream: string | null
  ahead: number
  behind: number
  current: boolean
}

export interface GitRemoteInfo {
  name: string
  url: string
}

export interface GitPullRequestInfo {
  number: number
  title: string
  branch: string
  author: string
  url: string
  draft: boolean
}

export interface GitPullRequestState {
  provider: 'github' | null
  available: boolean
  authenticated: boolean
  message: string | null
  items: GitPullRequestInfo[]
}

export interface GitSubmoduleInfo {
  path: string
  hash: string
  state: 'clean' | 'modified' | 'uninitialized' | 'conflict'
}

export interface GitTagInfo {
  name: string
  hash: string
}

export interface GitStashInfo {
  ref: string
  message: string
  /** Unix epoch seconds of the stash commit. */
  timestamp: number
  /** First parent of the stash commit — the commit it was taken on. */
  baseHash: string
}

export interface GitActivityAuthor {
  name: string
  email: string
  commits: number
}

export interface GitActivityDay {
  /** Local date as YYYY-MM-DD. */
  date: string
  commits: number
  authors?: GitActivityAuthor[]
}

export interface GitRepositoryOverview {
  currentBranch: string | null
  detached: boolean
  branches: GitBranchInfo[]
  remotes: GitRemoteInfo[]
  stashCount: number
  stashes: GitStashInfo[]
  tags: GitTagInfo[]
  /** Commits per day over roughly the last 26 weeks, for the sidebar heatmap. */
  activity: GitActivityDay[]
  pullRequests: GitPullRequestState
  submodules: GitSubmoduleInfo[]
}

export interface GitCommitFileInfo {
  path: string
  previousPath: string | null
  status: 'A' | 'M' | 'D' | 'R' | 'C' | 'T' | 'U' | 'X' | 'B'
}

export interface GitCommitDetails extends GitCommitInfo {
  body: string
  message: string
  files: GitCommitFileInfo[]
}

export interface GitCommitDiffResponse {
  patch: string
  truncated: boolean
}

export type GitAction =
  | 'fetch'
  | 'pull'
  | 'pull-rebase'
  | 'pull-merge'
  | 'push'
  | 'force-push'
  | 'create-branch'
  | 'checkout-branch'
  | 'checkout-remote'
  | 'checkout-tag'
  | 'checkout-commit'
  | 'create-tag'
  | 'delete-tag'
  | 'push-tag'
  | 'stash'
  | 'stash-file'
  | 'stash-pop'
  | 'stash-apply'
  | 'stash-drop'
  | 'merge'
  | 'rebase'
  | 'fast-forward'
  | 'rename-branch'
  | 'delete-branch'
  | 'set-upstream'
  | 'unset-upstream'
  | 'discard-file'
  | 'discard-all'
  | 'amend-commit'

interface OtherGitActionInput {
  action: Exclude<GitAction, 'stash' | 'stash-file' | 'amend-commit'>
  target?: string
  name?: string
  upstream?: string
  message?: string
}

export type GitActionInput =
  | OtherGitActionInput
  | { action: 'stash'; message?: string; target?: never; filePath?: never }
  | { action: 'stash-file'; filePath: string; target?: never; message?: never }
  | { action: 'amend-commit'; expectedHead: string; message: string }

export type GitActionRequest = GitActionInput & { cwd: string }

export interface GitActionResponse {
  hash: string | null
  message: string
}

export type GitBranchContextAction =
  | 'checkout'
  | 'push'
  | 'merge'
  | 'rebase'
  | 'create-branch'
  | 'rename'
  | 'set-upstream'
  | 'unset-upstream'
  | 'delete'
  | 'copy-name'

export interface GitContextMenuSelection<T extends string = string> {
  action: T
  value?: string
}

export interface GitCommitMessageResponse {
  message: string
  provider: string
  modelId: string
}

export interface GitCommitResponse {
  hash: string
}

export interface FileTreeEntry {
  name: string
  path: string
  isDirectory: boolean
  workspaceFolderId?: string
}

export type FilePreviewKind = 'text' | 'image' | 'audio' | 'pdf' | 'docx' | 'binary'

export interface FilePreview {
  kind: FilePreviewKind
  path: string
  name: string
  size: number
  language?: string
  mime?: string
  text?: string
  truncated?: boolean
  readOnlyReason?: 'encoding'
  base64?: string
  revision?: string
}

export interface FileWriteResult {
  path: string
  size: number
  revision: string
}

export interface AgentEvent {
  type: string
  [key: string]: unknown
}

export interface AgentStateSnapshot {
  sessionId: string
  sessionFile: string
  status: AgentRuntimeStatus
  isStreaming: boolean
  isPromptRunning: boolean
  isBashRunning: boolean
  isCompacting: boolean
  autoCompactionEnabled: boolean
  model?: { id: string; provider: string }
  thinkingLevel: string
  contextUsage: {
    percent: number | null
    contextWindow: number
    tokens: number | null
  } | null
  /** Smart / native compaction status for the context HUD. Absent on older runtimes. */
  compaction?: import('../workspace/smart-compaction').CompactionStatus
  pendingMessageCount: number
  queuedMessages: { steering: string[]; followUp: string[] }
}

export interface AgentImageAttachment {
  type: 'image'
  data: string
  mimeType: string
}

export interface StartAgentSessionInput {
  sessionId?: string
  cwd?: string
  message?: string
  toolNames?: string[]
  customToolNames?: string[]
  provider?: string
  modelId?: string
  thinkingLevel?: string
  permissionMode?: string
}

export interface PromptAgentInput {
  projectReferences?: {
    cwd: string
    items: import('../workspace/project-reference').PromptProjectReference[]
  }
  sessionId: string
  message: string
  images?: AgentImageAttachment[]
  streamingBehavior?: 'steer' | 'followUp'
}

export interface WorkspaceTab {
  id: string
  kind: 'chat' | 'file' | 'diff'
  title: string
  sessionId?: string
  filePath?: string
  closable: boolean
}

export type SessionContextAction =
  | 'pin'
  | 'unpin'
  | 'open'
  | 'edit'
  | 'rename'
  | 'archive'
  | 'fork'
  | 'export-html'
  | 'export-md'
  | 'reveal'
  | 'delete'
  | 'open-worktree'

export type SessionFolderContextAction = 'remove'

export type WorkspaceFolderRole = 'main' | 'reference' | 'dependency' | 'docs'

export interface WorkspaceFolder {
  id: string
  name: string
  path: string
  resolvedPath: string
  role: WorkspaceFolderRole
  readonly: boolean
  exists: boolean
}

export interface AgentWorkspace {
  id: string
  name: string
  workspaceFile: string | null
  folders: WorkspaceFolder[]
  settings: Record<string, unknown>
  createdAt: number
  updatedAt: number
}

export interface RecentWorkspace {
  id: string
  name: string
  workspaceFile: string | null
  folderPaths: string[]
  lastOpenedAt: number
}

export interface WorkspaceFolderSnapshot {
  id: string
  path: string
  role: WorkspaceFolderRole
  readonly?: boolean
}

export interface SessionWorkspaceBinding {
  workspaceId: string
  mainFolderId?: string
  folders: WorkspaceFolderSnapshot[]
}

export interface FileSearchHit {
  workspaceFolderId: string
  workspaceFolderName: string
  relativePath: string
  absolutePath: string
  line?: number
  preview?: string
}

export type FileSearchScope = 'workspace' | 'main' | 'folder'

export interface GitRepositoryStatus extends GitStatusResponse {
  folderId: string
  folderName: string
  branch: string | null
}

export type ProjectContextAction =
  | 'pin'
  | 'unpin'
  | 'open'
  | 'edit'
  | 'rename'
  | 'export-html'
  | 'export-md'
  | 'reveal'
  | 'remove'
  | 'archive-chats'
  | 'create-worktree'
  | 'set-main'
  | 'set-role-reference'
  | 'set-role-dependency'
  | 'set-role-docs'
  | 'toggle-readonly'
  | 'open-terminal'
  | 'relocate'
