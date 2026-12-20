<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Folder,
  FolderOpen,
  FolderX,
  Wrench,
  Gauge,
  GitBranch,
  MessageSquare,
  SquarePen,
  Search,
  Pin,
  Plus,
  RefreshCw,
  Trash2,
  X
} from '@lucide/vue'
import { toast } from 'vue-sonner'
import IconButton from '@renderer/components/ui/IconButton.vue'
import EmptyState from '@renderer/components/ui/EmptyState.vue'
import Button from '@renderer/components/ui/Button.vue'
import Dialog from '@renderer/components/ui/Dialog.vue'
import Input from '@renderer/components/ui/Input.vue'
import ContextMenu from '@renderer/components/ui/ContextMenu.vue'
import { useSessionStore } from '@renderer/stores/sessions'
import { useWorkspaceStore } from '@renderer/stores/workspace'
import { useAgentStore } from '@renderer/stores/agent'
import { useModelsStore } from '@renderer/stores/models'
import { useSettingsStore } from '@renderer/stores/settings'
import { useHarnessStore } from '@renderer/stores/harness'
import HarnessContextGauge from '@renderer/features/harness/HarnessContextGauge.vue'
import { askConfirm } from '@renderer/composables/useConfirmDialog'
import { callApi, getApi, getErrorMessage } from '@renderer/composables/useApi'
import { useProjectInstructions } from '@renderer/composables/useProjectInstructions'
import type {
  ProjectContextAction,
  RecentWorkspace,
  SessionContextAction,
  SessionFolderContextAction,
  SessionInfo,
  SessionProjectGroup,
  WorkspaceFolder
} from '@shared/types/workspace'
import { usePetStore } from '@renderer/stores/pet'
import StarshipEngineHud from '@renderer/components/starship/StarshipEngineHud.vue'
import StarshipModelHud from '@renderer/components/starship/StarshipModelHud.vue'
import ProjectWorkspaceDialog from './ProjectWorkspaceDialog.vue'
import RenameDialog from './RenameDialog.vue'
import { toNativeMenuLocale } from '@shared/constants/language'
import { projectIdentityKey } from '@shared/workspace/project-identity'
import { projectDisplayName } from '@shared/workspace/session-tree'
import {
  getProjectContextMenuLabels,
  getSessionContextMenuLabels
} from '@shared/workspace/context-menu-labels'
import { getActiveVisualSkin } from '@renderer/utils/visual-skin'
import { usesThemedContextMenu } from '@renderer/utils/skin-catalog'
import { rendererPlatformHint } from '@renderer/utils/provider-credentials'
import {
  canPickFoldersAndFilesTogether,
  droppedProjectSourceKind,
  splitProjectSources
} from '@shared/workspace/project-sources'

type WorkspaceSection = 'workspace' | 'tools'
type SidebarMenuEntry =
  | {
      type: 'action'
      id: string
      label: string
      danger?: boolean
      testId?: string
    }
  | { type: 'separator'; id: string }

const pet = usePetStore()
const { openProjectInstructions } = useProjectInstructions()

const props = withDefaults(
  defineProps<{
    activeSection?: WorkspaceSection
    activeTool?: 'harness' | 'orchestration'
    initializing?: boolean
  }>(),
  {
    activeSection: 'workspace',
    activeTool: 'harness'
  }
)
const emit = defineEmits<{
  'focus-composer': []
  'section-change': [section: WorkspaceSection]
}>()

// Completing background work must not reclaim focus after the user moved on.
function captureComposerFocus() {
  const owner = document.activeElement
  return () => {
    if (document.activeElement === owner || document.activeElement === document.body)
      emit('focus-composer')
  }
}
const { t, locale } = useI18n()
const sessions = useSessionStore()
const workspace = useWorkspaceStore()
const agent = useAgentStore()
const models = useModelsStore()
const settings = useSettingsStore()
const harness = useHarnessStore()
const section = computed(() => props.activeSection)
const collapsedSessionIds = ref<string[]>([])
const collapsedProjectKeys = ref<string[]>([])
const sessionSearchOpen = ref(false)
const sessionSearchQuery = ref('')
const sessionSearchInput = ref<HTMLInputElement | null>(null)
const dragActive = ref(false)
const refreshing = ref(false)
const importingProject = ref(false)
const editingProject = ref<SessionProjectGroup | null>(null)
const editingName = ref('')
const editingFolders = ref<WorkspaceFolder[]>([])
const savingSessionFolders = ref(false)
const renaming = ref<{ session?: SessionInfo; project?: SessionProjectGroup } | null>(null)
const renameValue = ref('')
const renameSaving = ref(false)
const branchingProject = ref<SessionProjectGroup | null>(null)
const branchName = ref('')
const branchSaving = ref(false)
const sidebarMenu = ref<
  | { kind: 'project'; group: SessionProjectGroup; x: number; y: number }
  | { kind: 'session'; session: SessionInfo; x: number; y: number }
  | { kind: 'folder'; session: SessionInfo; folder: WorkspaceFolder; x: number; y: number }
  | null
>(null)
let dragDepth = 0

const projectGroups = computed(() =>
  workspace.sessionProjectGroups.filter((group) => !workspace.isDefaultWorkspace(group.projectRoot))
)
const chatSessions = computed(() =>
  workspace.sessionProjectGroups
    .filter((group) => workspace.isDefaultWorkspace(group.projectRoot))
    .flatMap((group) => group.sessions)
    .sort(
      (a, b) =>
        Number(workspace.isSessionPinned(b.id)) - Number(workspace.isSessionPinned(a.id)) ||
        b.modified.localeCompare(a.modified)
    )
)
const sessionQuery = computed(() => sessionSearchQuery.value.trim().toLowerCase())
function matchesSessionQuery(session: SessionInfo, query: string): boolean {
  if (sessionTitle(session).toLowerCase().includes(query)) return true
  return workspace
    .sessionFolders(session)
    .some((folder) => folder.name.toLowerCase().includes(query))
}
// Search only narrows what is listed: the project's own collapse state is
// ignored while a query is active so the matches stay reachable.
const visibleChatSessions = computed(() => {
  const query = sessionQuery.value
  if (!query) return chatSessions.value
  return chatSessions.value.filter((session) => matchesSessionQuery(session, query))
})
const visibleProjectGroups = computed(() => {
  const query = sessionQuery.value
  if (!query) return projectGroups.value
  const groups: SessionProjectGroup[] = []
  for (const group of projectGroups.value) {
    if (group.name.toLowerCase().includes(query)) {
      groups.push(group)
      continue
    }
    const matched = group.sessions.filter((session) => matchesSessionQuery(session, query))
    if (matched.length) groups.push({ ...group, sessions: matched })
  }
  return groups
})
const allProjectsCollapsed = computed(
  () =>
    projectGroups.value.length > 0 &&
    projectGroups.value.every((group) => isProjectCollapsed(group.projectKey))
)
const hasDefaultDraftSession = computed(
  () =>
    workspace.hasDraftSession &&
    workspace.isDefaultWorkspace(workspace.draftWorkspaceFolders[0]?.resolvedPath)
)
const newChatActive = computed(
  () => workspace.activeTab?.kind === 'chat' && workspace.activeTab.sessionId === 'new'
)
const creatingSession = ref(false)
const sectionItems = computed(() => [
  { id: 'workspace' as const, label: t('workspace.title'), icon: Folder },
  { id: 'tools' as const, label: t('workspace.tools'), icon: Wrench }
])
const activeProviderKey = computed(() => agent.state?.model?.provider ?? models.active.providerKey)
const activeModelId = computed(() => agent.state?.model?.id ?? models.active.modelId)
const themedMenuActive = computed(() => {
  const skin = getActiveVisualSkin(settings.settings)?.id
  return usesThemedContextMenu(skin)
})
const menuPlatform = computed(
  () =>
    rendererPlatformHint(
      typeof navigator === 'undefined' ? undefined : navigator.platform
    ) as NodeJS.Platform
)
const importProjectLabel = computed(() =>
  canPickFoldersAndFilesTogether(menuPlatform.value)
    ? t('workspace.importProject')
    : t('workspace.importProjectFolders')
)
const sidebarMenuLabel = computed(() => {
  const menu = sidebarMenu.value
  if (!menu) return ''
  if (menu.kind === 'project') return menu.group.name
  if (menu.kind === 'session') return sessionTitle(menu.session)
  return menu.folder.name
})
const sidebarMenuEntries = computed<SidebarMenuEntry[]>(() => {
  const menu = sidebarMenu.value
  if (!menu) return []
  if (menu.kind === 'session') {
    const labels = getSessionContextMenuLabels(toNativeMenuLocale(locale.value), menuPlatform.value)
    const entries: SidebarMenuEntry[] = []
    if (canRenameSession(menu.session)) {
      entries.push({
        type: 'action',
        id: 'rename',
        label: labels.rename,
        testId: 'session-context-action-rename'
      })
    }
    entries.push({
      type: 'action',
      id: 'delete',
      label: labels.delete,
      danger: true,
      testId: 'session-context-action-delete'
    })
    return entries
  }
  if (menu.kind === 'folder') {
    return [
      {
        type: 'action',
        id: 'remove',
        label: t('workspace.removeFolder'),
        danger: true,
        testId: 'folder-context-action-remove'
      }
    ]
  }
  const labels = getProjectContextMenuLabels(toNativeMenuLocale(locale.value), menuPlatform.value)
  const pinAction = workspace.isProjectPinned(menu.group.projectKey) ? 'unpin' : 'pin'
  const entries: SidebarMenuEntry[] = [
    { type: 'action', id: pinAction, label: labels[pinAction] },
    { type: 'action', id: 'open', label: labels.open },
    { type: 'action', id: 'edit', label: labels.edit },
    { type: 'action', id: 'rename', label: labels.rename },
    { type: 'action', id: 'instructions', label: labels.instructions },
    { type: 'action', id: 'archive-chats', label: labels.archiveChats },
    { type: 'action', id: 'create-worktree', label: labels.createWorktree },
    { type: 'separator', id: 'exports' },
    { type: 'action', id: 'export-html', label: labels.exportHtml },
    { type: 'action', id: 'export-md', label: labels.exportMarkdown },
    { type: 'action', id: 'reveal', label: labels.reveal },
    { type: 'separator', id: 'remove' },
    { type: 'action', id: 'remove', label: labels.remove, danger: true }
  ]
  return entries.map((entry) =>
    entry.type === 'action' ? { ...entry, testId: `project-context-action-${entry.id}` } : entry
  )
})

function running(id: string): boolean {
  return agent.runningIds.includes(id)
}

function sessionTitle(session: SessionInfo): string {
  return (
    session.name ||
    (session.messageCount === 0 ? t('workspace.newSession') : session.firstMessage) ||
    session.id
  )
}

function sessionFolders(session: SessionInfo): WorkspaceFolder[] {
  return workspace.sessionFolders(session)
}

// A session without its first turn has nothing to rename yet; only deletion applies.
function canRenameSession(session: SessionInfo): boolean {
  return session.messageCount > 0
}

function selectSection(next: WorkspaceSection) {
  emit('section-change', next)
}

// Select the session before any workspace work: the chat has to switch right away,
// independent of how long binding the project folders takes.
function openSessionTab(session: SessionInfo): void {
  sessions.selectSession(session.id)
  workspace.ensureChatTab(session.id, sessionTitle(session).slice(0, 28))
}

async function openSession(session: SessionInfo, focusComposer = captureComposerFocus()) {
  openSessionTab(session)
  try {
    await discardUntouchedDraft()
  } catch (error) {
    toast.error(getErrorMessage(error))
  }
  focusComposer()
}

async function newSession() {
  if (props.initializing || creatingSession.value) return
  const focusComposer = captureComposerFocus()
  creatingSession.value = true
  try {
    const session = await callApi(() => getApi().sessions.create())
    agent.initializeNewSession(session.id)
    sessions.items = [session, ...sessions.items.filter((item) => item.id !== session.id)]
    await openSession(session, focusComposer)
    emit('section-change', 'workspace')
  } catch (error) {
    toast.error(getErrorMessage(error))
  } finally {
    creatingSession.value = false
  }
}

async function newSessionFromProject(group: SessionProjectGroup) {
  if (workspace.isRootMissing(group.projectRoot)) {
    toast.error(t('workspace.projectFolderMissing', { path: group.projectRoot }))
    return
  }
  collapsedProjectKeys.value = collapsedProjectKeys.value.filter((key) => key !== group.projectKey)
  const focusComposer = captureComposerFocus()
  // Clear the selected conversation before binding the project: authorizing the
  // folders and syncing the workspace take a while, and the previous transcript
  // must not stay on screen for them.
  sessions.selectSession(null)
  workspace.ensureChatTab('new', t('workspace.newSession'))
  try {
    // Switching projects must not leave the previous empty new conversation behind.
    await discardUntouchedDraft()
    await workspace.startDraftFromProject(group.projectRoot)
    // Binding the project cleared the file tree; load it for the new roots.
    await Promise.all([workspace.loadFiles(), workspace.loadGit()])
    focusComposer()
  } catch (error) {
    toast.error(getErrorMessage(error))
  }
}

async function openDraftSession() {
  if (!workspace.hasDraftSession) return
  const focusComposer = captureComposerFocus()
  sessions.selectSession(null)
  workspace.ensureChatTab('new', t('workspace.newSession'))
  await workspace.restoreDraftWorkspace()
  focusComposer()
}

function isProjectActive(group: SessionProjectGroup): boolean {
  return newChatActive.value && hasProjectDraft(group)
}

function hasProjectDraft(group: SessionProjectGroup): boolean {
  return workspace.hasDraftSession && workspace.draftWorkspaceFolders[0]?.id === group.projectKey
}

function draftSessionUntouched(): boolean {
  return (
    !workspace.draft.trim() &&
    !workspace.draftImages.length &&
    !workspace.draftSkill &&
    !workspace.draftChatRef
  )
}

// Leaving an untouched new conversation removes it from the project list instead
// of keeping an empty draft next to real conversations.
async function discardUntouchedDraft(): Promise<void> {
  if (!workspace.hasDraftSession || !draftSessionUntouched()) return
  await workspace.discardDraftSession()
}

function isProjectCollapsed(projectKey: string): boolean {
  return collapsedProjectKeys.value.includes(projectKey)
}

function isProjectExpanded(projectKey: string): boolean {
  return Boolean(sessionQuery.value) || !isProjectCollapsed(projectKey)
}

// A project row only navigates: it opens one of its conversations (or the draft it
// already owns) and never starts a new conversation on its own.
async function openProjectGroup(group: SessionProjectGroup) {
  if (group.sessions.length) {
    collapsedProjectKeys.value = isProjectCollapsed(group.projectKey)
      ? collapsedProjectKeys.value.filter((key) => key !== group.projectKey)
      : [...collapsedProjectKeys.value, group.projectKey]
  }
  if (newChatActive.value && hasProjectDraft(group)) return
  emit('section-change', 'workspace')
  const current = group.sessions.find((session) => session.id === sessions.currentId)
  if (current) return
  const target = group.sessions[0]
  if (target) {
    openSessionTab(target)
    return
  }
  await openDraftSession()
}

async function removeProject(group: SessionProjectGroup) {
  const confirmed = await askConfirm({
    title: t('workspace.deleteProjectTitle'),
    description: t('workspace.deleteProjectConfirm', { name: group.name }),
    confirmLabel: t('common.delete'),
    tone: 'danger'
  })
  if (!confirmed) return
  await workspace.removeProjectEntry(group.projectKey)
  toast.success(t('workspace.importedProjectRemoved'))
}

async function onProjectContextMenu(group: SessionProjectGroup, event: MouseEvent) {
  event.preventDefault()
  event.stopPropagation()
  if (workspace.isDefaultWorkspace(group.projectRoot)) return
  if (themedMenuActive.value) {
    sidebarMenu.value = {
      kind: 'project',
      group,
      x: event.clientX,
      y: event.clientY
    }
    return
  }
  try {
    await handleProjectContextMenu(group)
  } catch (error) {
    toast.error(getErrorMessage(error))
  }
}

async function handleProjectContextMenu(group: SessionProjectGroup) {
  const action = await callApi(() =>
    getApi().workspace.projectContextMenu(
      group.projectKey,
      group.projectRoot,
      workspace.isProjectPinned(group.projectKey),
      toNativeMenuLocale(locale.value)
    )
  )
  if (action) await runProjectContextAction(group, action)
}

async function runProjectContextAction(group: SessionProjectGroup, action: ProjectContextAction) {
  if (action === 'pin' || action === 'unpin') {
    workspace.setProjectPinned(group.projectKey, action === 'pin')
  } else if (action === 'open') {
    collapsedProjectKeys.value = collapsedProjectKeys.value.filter(
      (key) => key !== group.projectKey
    )
    const session =
      group.sessions.find((item) => item.id === sessions.currentId) ?? group.sessions[0]
    if (session) await openSession(session)
    else await newSessionFromProject(group)
  } else if (action === 'edit') {
    editingProject.value = group
    editingName.value = group.name
    editingFolders.value = workspace.projectSourceRoots(group.projectRoot).map((root, index) => ({
      id: projectIdentityKey(root),
      name: projectDisplayName(root),
      path: root,
      resolvedPath: root,
      role: index === 0 ? 'main' : 'reference',
      readonly: false,
      exists: true
    }))
  } else if (action === 'rename') {
    renaming.value = { project: group }
    renameValue.value = group.name
  } else if (action === 'instructions') {
    await openProjectInstructions(group.projectRoot)
  } else if (action === 'archive-chats') {
    const confirmed = await askConfirm({
      title: t('workspace.archiveProjectTitle'),
      description: t('workspace.archiveProjectConfirm', {
        name: group.name,
        count: group.sessions.length
      }),
      confirmLabel: t('workspace.archiveProjectTitle')
    })
    if (!confirmed) return
    workspace.rememberImportedProjects([group.projectRoot])
    workspace.archiveProjectSessions(group.projectKey)
    toast.success(t('workspace.projectChatsArchived'))
  } else if (action === 'create-worktree') {
    branchingProject.value = group
    branchName.value = ''
  } else if (action === 'export-html' || action === 'export-md') {
    if (!group.sessions.length) {
      toast.info(t('workspace.noSessionsToExport'))
      return
    }
    const path = await callApi(() =>
      getApi().sessions.exportProject(
        group.name,
        group.sessions.map((session) => session.id),
        action === 'export-html' ? 'html' : 'markdown'
      )
    )
    if (path) toast.success(t('workspace.exported'), { description: path })
  } else if (action === 'reveal') {
    await callApi(() => getApi().system.showItem(group.projectRoot))
  } else if (action === 'remove') {
    await removeProject(group)
  }
}

async function runSidebarMenuAction(id: string) {
  const menu = sidebarMenu.value
  if (!menu) return
  try {
    if (menu.kind === 'project') {
      await runProjectContextAction(menu.group, id as ProjectContextAction)
    } else if (menu.kind === 'session') {
      await runSessionContextAction(menu.session, id as SessionContextAction)
    } else {
      await runFolderContextAction(menu.session, menu.folder, id as SessionFolderContextAction)
    }
  } catch (error) {
    toast.error(getErrorMessage(error))
  }
}

async function createProjectBranch() {
  if (!branchingProject.value || branchSaving.value || !branchName.value.trim()) return
  branchSaving.value = true
  try {
    const result = await callApi(() =>
      getApi().worktrees.create(branchingProject.value!.projectRoot, branchName.value.trim())
    )
    workspace.rememberImportedProjects([result.path])
    branchingProject.value = null
    toast.success(t('workspace.worktreeCreated'), { description: result.path })
  } catch (error) {
    toast.error(getErrorMessage(error))
  } finally {
    branchSaving.value = false
  }
}

async function openAsMainProject(
  directories: string[],
  focusComposer = captureComposerFocus()
): Promise<void> {
  await sessions.refresh(true)
  if (directories.length === 1) {
    await workspace.resetDraftWorkspace(directories[0])
    workspace.rememberImportedProjects(workspace.draftProjectRoots)
  } else {
    await workspace.resetDraftWorkspaceRoots(directories)
    workspace.rememberDraftProject()
  }
  sessions.selectSession(null)
  workspace.ensureChatTab('new', t('workspace.newSession'))
  emit('section-change', 'workspace')
  await Promise.all([workspace.loadFiles(), workspace.loadGit()])
  focusComposer()
}

async function pickProject(): Promise<boolean> {
  if (importingProject.value) return false
  importingProject.value = true
  try {
    const dir = await callApi(() => getApi().workspace.pickDirectory())
    if (!dir) return false
    await openAsMainProject([dir])
    toast.success(t('workspace.projectPicked'), { description: dir })
    return true
  } catch (error) {
    toast.error((error as { message?: string }).message ?? t('common.failed'))
    return false
  } finally {
    importingProject.value = false
  }
}

async function openProjectSources(
  sources: string[],
  focusComposer = captureComposerFocus()
): Promise<void> {
  const { workspaceFile, directories } = splitProjectSources(sources)
  if (!workspaceFile) return openAsMainProject(directories, focusComposer)
  await sessions.refresh(true)
  await workspace.importDraftWorkspaceFile(workspaceFile, directories)
  workspace.rememberDraftProject()
  sessions.selectSession(null)
  workspace.ensureChatTab('new', t('workspace.newSession'))
  emit('section-change', 'workspace')
  await Promise.all([workspace.loadFiles(), workspace.loadGit()])
  focusComposer()
}

// One dialog for both cases: a single folder opens as a project, anything else
// (multiple folders or a .code-workspace file) opens as one multi-root project.
async function importProjectSources(): Promise<boolean> {
  if (importingProject.value) return false
  const focusComposer = captureComposerFocus()
  importingProject.value = true
  try {
    const sources = await callApi(() => getApi().workspace.pickWorkspaceSources())
    if (!sources.length) return false
    const { workspaceFile, directories } = splitProjectSources(sources)
    await openProjectSources(sources, focusComposer)
    if (!workspaceFile && directories.length === 1)
      toast.success(t('workspace.projectPicked'), { description: directories[0] })
    else
      toast.success(t('workspace.workspaceOpened'), {
        description: workspaceFile ?? directories[0]
      })
    return true
  } catch (error) {
    toast.error((error as { message?: string }).message ?? t('common.failed'))
    return false
  } finally {
    importingProject.value = false
  }
}

async function refreshWorkspace() {
  if (refreshing.value) return
  refreshing.value = true
  try {
    await sessions.refresh(true)
    workspace.pruneUnavailableSessionTabs()
    await workspace.refreshSessionBindings()
    if (sessions.currentId) await workspace.restoreSessionWorkspace(sessions.currentId)
    await Promise.all([workspace.refreshContent(), harness.load(sessions.currentId)])
  } finally {
    refreshing.value = false
  }
}

async function addFolder(target?: SessionInfo): Promise<boolean> {
  const dir = await callApi(() => getApi().workspace.pickDirectory())
  if (!dir) return false
  await callApi(() => getApi().workspace.allowRoot(dir))
  const session = target ?? sessions.current
  if (session) {
    if (sessions.currentId !== session.id) {
      sessions.selectSession(session.id)
      workspace.ensureChatTab(session.id, sessionTitle(session).slice(0, 28))
      await workspace.restoreSessionWorkspace(session.id)
    }
    workspace.addProjectRoot(dir)
    await workspace.syncActiveWorkspace()
    await workspace.bindCurrentSession(session.id)
  } else {
    if (workspace.activeSessionWorkspaceId !== null) await workspace.restoreDraftWorkspace()
    workspace.addProjectRoot(dir)
    await workspace.syncActiveWorkspace()
    workspace.markDraftSessionVisible()
    workspace.rememberDraftProject()
  }
  await Promise.all([workspace.loadFiles(), workspace.loadGit()])
  toast.success(t('workspace.folderAdded'), { description: dir })
  return true
}

async function openWorkspaceFile(): Promise<boolean> {
  const path = await callApi(() => getApi().workspace.pickWorkspaceFile())
  if (!path) return false
  await sessions.refresh(true)
  await workspace.openWorkspaceFile(path)
  if (sessions.currentId) await workspace.bindCurrentSession(sessions.currentId)
  else workspace.rememberDraftProject()
  workspace.ensureChatTab(
    sessions.currentId ?? 'new',
    sessions.current ? sessionTitle(sessions.current).slice(0, 28) : t('workspace.newSession')
  )
  toast.success(t('workspace.workspaceOpened'), { description: path })
  return true
}

async function saveWorkspace(): Promise<boolean> {
  const dest = await callApi(() => getApi().workspace.saveWorkspaceFile())
  if (!dest) return false
  await workspace.saveWorkspaceAs(dest)
  toast.success(t('workspace.workspaceSaved'), { description: dest })
  return true
}

function isCollapsed(sessionId: string): boolean {
  return collapsedSessionIds.value.includes(sessionId)
}

function toggleSessionSearch() {
  sessionSearchOpen.value = !sessionSearchOpen.value
  if (!sessionSearchOpen.value) {
    sessionSearchQuery.value = ''
    return
  }
  void nextTick(() => sessionSearchInput.value?.focus())
}

// One toggle for the whole list, so an already collapsed panel can be reopened.
function toggleAllProjects() {
  collapsedProjectKeys.value = allProjectsCollapsed.value
    ? []
    : projectGroups.value.map((group) => group.projectKey)
}

function toggleSession(sessionId: string) {
  collapsedSessionIds.value = isCollapsed(sessionId)
    ? collapsedSessionIds.value.filter((id) => id !== sessionId)
    : [...collapsedSessionIds.value, sessionId]
}

function hasFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files')
}

function onDragEnter(event: DragEvent) {
  if (!hasFiles(event)) return
  dragDepth += 1
  dragActive.value = true
}

function onDragLeave() {
  if (!dragActive.value) return
  dragDepth = Math.max(0, dragDepth - 1)
  if (dragDepth === 0) dragActive.value = false
}

function onDragOver(event: DragEvent) {
  if (!hasFiles(event) || !event.dataTransfer) return
  event.dataTransfer.dropEffect = 'copy'
}

async function onDrop(event: DragEvent) {
  dragDepth = 0
  dragActive.value = false
  if (importingProject.value) return
  // Drag data is only readable while the drop event is dispatching, so collect files first.
  const files: File[] = []
  for (const item of Array.from(event.dataTransfer?.items ?? [])) {
    if (item.kind !== 'file' || !droppedProjectSourceKind(item.webkitGetAsEntry?.())) continue
    const file = item.getAsFile()
    if (file) files.push(file)
  }
  if (!files.length) {
    toast.error(t('workspace.dropFolderOnly'))
    return
  }
  importingProject.value = true
  try {
    const sources: string[] = []
    for (const file of files) {
      const path = await getApi().workspace.getPathForFile(file)
      if (path) sources.push(path)
    }
    if (!sources.length) {
      toast.error(t('workspace.dropFolderOnly'))
      return
    }
    const { workspaceFile, directories } = splitProjectSources(sources)
    await openProjectSources(sources)
    if (workspaceFile) toast.success(t('workspace.workspaceOpened'), { description: workspaceFile })
    else
      toast.success(
        directories.length === 1
          ? t('workspace.projectDropped')
          : t('workspace.projectsDropped', { count: directories.length })
      )
  } catch (error) {
    toast.error((error as { message?: string }).message ?? t('common.failed'))
  } finally {
    importingProject.value = false
  }
}

async function onContextMenu(session: SessionInfo, event: MouseEvent) {
  event.preventDefault()
  event.stopPropagation()
  if (themedMenuActive.value) {
    sidebarMenu.value = {
      kind: 'session',
      session,
      x: event.clientX,
      y: event.clientY
    }
    return
  }
  const action = await callApi(() =>
    getApi().sessions.contextMenu(
      session.id,
      Boolean(session.worktreeBranch),
      workspace.isSessionPinned(session.id),
      toNativeMenuLocale(locale.value),
      canRenameSession(session)
    )
  )
  if (action) await runSessionContextAction(session, action)
}

async function runSessionContextAction(session: SessionInfo, action: SessionContextAction) {
  if (action === 'rename') {
    renaming.value = { session }
    renameValue.value = sessionTitle(session)
  } else if (action === 'delete') {
    await deleteSession(session)
  }
}

async function saveRename() {
  if (!renaming.value || renameSaving.value || !renameValue.value.trim()) return
  renameSaving.value = true
  try {
    const name = renameValue.value.trim()
    if (renaming.value.session) {
      const id = renaming.value.session.id
      await callApi(() => getApi().sessions.rename(id, name))
      await sessions.refresh(true)
      const tab = workspace.tabs.find((item) => item.kind === 'chat' && item.sessionId === id)
      if (tab) tab.title = name.slice(0, 28)
    } else if (renaming.value.project) {
      const root = renaming.value.project.projectRoot
      workspace.saveProjectSettings(root, name, workspace.projectSourceRoots(root))
    }
    renaming.value = null
  } catch (error) {
    toast.error(getErrorMessage(error))
  } finally {
    renameSaving.value = false
  }
}

async function deleteSession(session: SessionInfo) {
  const ok = await askConfirm({
    title: t('workspace.deleteTitle'),
    description: t('workspace.deleteConfirm', { name: sessionTitle(session) }),
    confirmLabel: t('common.delete'),
    tone: 'danger'
  })
  if (!ok) return
  await callApi(() => getApi().sessions.delete(session.id))
  const root = sessionFolders(session)[0]?.resolvedPath
  if (root) workspace.rememberImportedProjects([root])
  if (session.transient) sessions.removeTransientSession(session.id)
  workspace.forgetSession(session.id)
  await sessions.refresh(true)
}

/** Only the session area's own conversations are cleared: project sessions stay untouched. */
async function clearNonProjectSessions() {
  const targets = chatSessions.value
  if (!targets.length) return
  const ok = await askConfirm({
    title: t('workspace.clearNonProjectSessionsHint'),
    description: t('workspace.clearNonProjectSessionsConfirm', { count: targets.length }),
    confirmLabel: t('workspace.clearNonProjectSessions'),
    tone: 'danger'
  })
  if (!ok) return
  for (const session of targets) {
    await callApi(() => getApi().sessions.delete(session.id))
    workspace.forgetSession(session.id)
  }
  await sessions.refresh(true)
  toast.success(t('workspace.clearNonProjectSessionsDone'))
}

async function removeFolder(session: SessionInfo, folder: WorkspaceFolder) {
  const folders = sessionFolders(session)
  if (folders.length <= 1) return
  const confirmed = await askConfirm({
    title: t('workspace.removeFolder'),
    description: folder.name,
    confirmLabel: t('workspace.removeFolder'),
    tone: 'danger'
  })
  if (!confirmed) return
  await workspace.saveSessionFolders(
    session.id,
    folders.filter((candidate) => candidate.id !== folder.id)
  )
  toast.success(t('workspace.projectRemoved'), { description: folder.name })
}

async function onFolderContextMenu(
  session: SessionInfo,
  folder: WorkspaceFolder,
  event: MouseEvent
) {
  event.preventDefault()
  event.stopPropagation()
  if (sessionFolders(session).length <= 1) return
  if (themedMenuActive.value) {
    sidebarMenu.value = {
      kind: 'folder',
      session,
      folder,
      x: event.clientX,
      y: event.clientY
    }
    return
  }
  const action = await callApi(() =>
    getApi().workspace.sessionFolderContextMenu(toNativeMenuLocale(locale.value))
  )
  if (action) await runFolderContextAction(session, folder, action)
}

async function runFolderContextAction(
  session: SessionInfo,
  folder: WorkspaceFolder,
  action: SessionFolderContextAction
) {
  if (action === 'remove') await removeFolder(session, folder)
}

async function addEditingFolder() {
  const dir = await callApi(() => getApi().workspace.pickDirectory())
  if (!dir) return
  const id = projectIdentityKey(dir)
  if (editingFolders.value.some((folder) => folder.id === id)) return
  editingFolders.value = [
    ...editingFolders.value,
    {
      id,
      name: projectDisplayName(dir),
      path: dir,
      resolvedPath: dir,
      role: editingFolders.value.length === 0 ? 'main' : 'reference',
      readonly: false,
      exists: true
    }
  ]
}

function removeEditingFolder(folder: WorkspaceFolder) {
  if (editingFolders.value[0]?.id === folder.id) return
  editingFolders.value = editingFolders.value
    .filter((candidate) => candidate.id !== folder.id)
    .map((candidate, index) => ({
      ...candidate,
      role: index === 0 ? 'main' : 'reference'
    }))
}

async function saveEditingFolders() {
  if (!editingProject.value || savingSessionFolders.value || !editingName.value.trim()) return
  savingSessionFolders.value = true
  try {
    for (const folder of editingFolders.value)
      await callApi(() => getApi().workspace.allowRoot(folder.resolvedPath))
    workspace.saveProjectSettings(
      editingProject.value.projectRoot,
      editingName.value,
      editingFolders.value.map((folder) => folder.resolvedPath)
    )
    toast.success(t('workspace.projectSettingsUpdated'))
    editingProject.value = null
  } catch (error) {
    toast.error(getErrorMessage(error))
  } finally {
    savingSessionFolders.value = false
  }
}

async function openRecent(item: RecentWorkspace) {
  await sessions.refresh(true)
  await workspace.openRecentWorkspace(item)
  if (sessions.currentId) await workspace.bindCurrentSession(sessions.currentId)
  else workspace.rememberDraftProject()
  workspace.ensureChatTab(
    sessions.currentId ?? 'new',
    sessions.current ? sessionTitle(sessions.current).slice(0, 28) : t('workspace.newSession')
  )
  toast.success(t('workspace.workspaceOpened'), {
    description: item.workspaceFile || item.folderPaths[0]
  })
}

function openSearch(): void {
  window.dispatchEvent(new CustomEvent('pi-harness:open-palette'))
}

defineExpose({
  pickProject,
  importProjectSources,
  addFolder,
  openWorkspaceFile,
  saveWorkspace,
  openRecent
})
</script>

<template>
  <aside
    data-testid="workspace-sidebar"
    class="workspace-control-panel relative flex w-[260px] shrink-0 flex-col bg-[var(--bg-sidebar)]"
    @dragenter.prevent="onDragEnter"
    @dragover.prevent="onDragOver"
    @dragleave.prevent="onDragLeave"
    @drop.prevent="onDrop"
  >
    <div
      class="mission-control-header flex min-h-[var(--height-page-header)] shrink-0 flex-wrap items-center justify-between gap-2 px-3 py-3"
    >
      <button
        type="button"
        :disabled="initializing || creatingSession"
        data-testid="workspace-new-session"
        class="flex min-h-9 shrink-0 grow basis-auto items-center gap-2 rounded-[10px] px-1 py-2 text-left text-[13px] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50"
        @click="newSession"
      >
        <SquarePen class="size-4 shrink-0" :stroke-width="1.75" aria-hidden="true" />
        <span class="whitespace-nowrap">{{ $t('workspace.newSession') }}</span>
      </button>
      <div
        data-testid="workspace-command-actions"
        class="workspace-command-actions workspace-command-actions--compact ml-auto flex shrink-0 items-center !gap-1"
      >
        <IconButton
          :label="$t('titlebar.commandPalette')"
          data-testid="workspace-search"
          class="!size-6 !rounded-[6px] !border-0 !bg-transparent !shadow-none"
          @click="openSearch"
        >
          <Search class="size-3.5" :stroke-width="1.75" aria-hidden="true" />
        </IconButton>
        <IconButton
          :disabled="refreshing"
          :label="$t('common.refresh')"
          class="!size-6 !rounded-[6px] !border-0 !bg-transparent !shadow-none"
          data-testid="workspace-refresh"
          @click="refreshWorkspace"
        >
          <RefreshCw
            class="size-3.5"
            :class="refreshing ? 'animate-spin' : ''"
            :stroke-width="1.75"
          />
        </IconButton>
        <IconButton
          :disabled="importingProject"
          :label="importProjectLabel"
          class="!size-6 !rounded-[6px] !border-0 !bg-transparent !shadow-none"
          data-testid="workspace-import-project"
          @click="importProjectSources"
        >
          <FolderOpen
            class="size-3.5"
            :class="importingProject ? 'animate-pulse' : ''"
            :stroke-width="1.75"
          />
        </IconButton>
      </div>
    </div>

    <div
      data-testid="workspace-section-tabs"
      data-snow-surface
      class="workspace-section-tabs grid shrink-0 gap-1 border-b border-[var(--border-subtle)] px-2 pb-2"
    >
      <button
        v-for="item in sectionItems"
        :key="item.id"
        :data-testid="`workspace-section-${item.id}`"
        class="workspace-section-tab flex min-w-0 items-center justify-center rounded-[8px] border border-transparent px-2 py-1.5 text-[12px] transition-colors duration-[var(--motion-fast)]"
        :class="
          section === item.id
            ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
            : 'border-transparent text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-secondary)]'
        "
        :aria-pressed="section === item.id"
        @click="selectSection(item.id as WorkspaceSection)"
      >
        <component
          :is="item.icon"
          class="size-3.5 shrink-0"
          :stroke-width="1.75"
          aria-hidden="true"
        />
        <span class="workspace-section-label">{{ item.label }}</span>
      </button>
    </div>

    <div data-snow-content class="min-h-0 flex-1 overflow-y-auto after:block after:h-12">
      <template v-if="section === 'workspace'">
        <div class="px-2 py-3" data-testid="workspace-session-tree">
          <div v-if="sessionSearchOpen" class="mb-2 px-1">
            <div class="relative">
              <Search
                class="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-[var(--text-tertiary)]"
                :stroke-width="1.75"
                aria-hidden="true"
              />
              <input
                ref="sessionSearchInput"
                v-model="sessionSearchQuery"
                type="search"
                data-testid="workspace-session-search-input"
                :placeholder="$t('workspace.searchSessionsPlaceholder')"
                :aria-label="$t('workspace.searchSessions')"
                class="h-7 w-full rounded-[8px] border border-[var(--control-border)] bg-[var(--control-bg)] pl-7 pr-2 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--control-placeholder)] focus:border-[var(--accent)] focus:outline-none focus:shadow-[var(--focus-ring)]"
                @keydown.esc="toggleSessionSearch"
              />
            </div>
          </div>
          <section data-testid="workspace-chat-list">
            <div class="mb-2 flex min-h-6 items-center justify-between gap-2 px-2">
              <p
                data-testid="workspace-sessions-heading"
                class="text-[11px] font-medium text-[var(--text-tertiary)]"
              >
                {{ $t('workspace.sessions') }}
              </p>
              <button
                v-if="chatSessions.length"
                type="button"
                data-testid="workspace-clear-non-project-sessions"
                class="inline-flex shrink-0 items-center gap-1 rounded-[6px] px-1.5 py-0.5 text-[11px] text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                :title="$t('workspace.clearNonProjectSessionsHint')"
                :aria-label="$t('workspace.clearNonProjectSessionsHint')"
                @click="clearNonProjectSessions"
              >
                <Trash2 class="size-3" :stroke-width="1.75" aria-hidden="true" />
                <span>{{ $t('workspace.clearNonProjectSessions') }}</span>
              </button>
            </div>
            <EmptyState
              v-if="!hasDefaultDraftSession && !visibleChatSessions.length"
              :title="sessionQuery ? $t('workspace.noSessionMatches') : $t('workspace.noSessions')"
              :description="
                sessionQuery ? $t('workspace.noSessionMatchesHint') : $t('workspace.noSessionsHint')
              "
              :icon="MessageSquare"
            />

            <button
              v-if="hasDefaultDraftSession"
              type="button"
              data-testid="workspace-draft-session"
              class="mb-1 flex h-8 w-full items-center gap-1.5 rounded-[var(--radius-sm)] px-2 text-left text-[12.5px]"
              :class="
                newChatActive
                  ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              "
              @click="openDraftSession"
            >
              <MessageSquare class="size-3.5 shrink-0" :stroke-width="1.7" />
              <span class="min-w-0 flex-1 truncate">{{ $t('workspace.newSession') }}</span>
            </button>

            <div v-for="session in visibleChatSessions" :key="session.id" class="mb-1">
              <div
                :data-testid="`session-row-${session.id}`"
                class="group flex h-8 items-center rounded-[10px] px-1 text-[13px]"
                :class="
                  sessions.currentId === session.id
                    ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                "
                @contextmenu="onContextMenu(session, $event)"
              >
                <button
                  v-if="session.transient"
                  type="button"
                  class="flex size-6 shrink-0 items-center justify-center rounded text-[var(--text-tertiary)] opacity-70 hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] hover:opacity-100"
                  :title="$t('common.delete')"
                  :aria-label="`${$t('common.delete')}: ${sessionTitle(session)}`"
                  @click.stop="deleteSession(session)"
                >
                  <X class="size-3.5" :stroke-width="1.75" />
                </button>
                <button
                  type="button"
                  class="flex min-w-0 flex-1 items-center gap-1.5 px-1 py-1 text-left"
                  :title="sessionTitle(session)"
                  @click="openSession(session)"
                >
                  <GitBranch
                    v-if="session.worktreeBranch"
                    class="size-3 shrink-0 text-[var(--text-tertiary)]"
                    :stroke-width="1.75"
                  />
                  <MessageSquare
                    v-else
                    class="size-3.5 shrink-0 text-[var(--text-tertiary)]"
                    :stroke-width="1.7"
                  />
                  <span class="min-w-0 flex-1 truncate">{{ sessionTitle(session) }}</span>
                  <Pin
                    v-if="workspace.isSessionPinned(session.id)"
                    class="size-3 shrink-0 text-[var(--text-tertiary)]"
                    :stroke-width="1.75"
                  />
                  <span
                    v-if="running(session.id)"
                    class="size-1.5 shrink-0 rounded-full bg-[var(--success)]"
                  />
                </button>
              </div>
            </div>
          </section>

          <section class="mt-4 pt-1">
            <div class="mb-1 flex min-h-6 items-center justify-between gap-2">
              <p
                data-testid="workspace-projects-heading"
                class="text-[11px] font-medium text-[var(--text-tertiary)]"
              >
                {{ $t('workspace.projects') }}
              </p>
              <div class="flex shrink-0 items-center gap-1">
                <IconButton
                  :label="
                    sessionSearchOpen
                      ? $t('workspace.closeSearchSessions')
                      : $t('workspace.searchSessions')
                  "
                  class="!size-6 !rounded-[6px] !border-0 !bg-transparent !shadow-none"
                  data-testid="workspace-search-sessions"
                  :aria-pressed="sessionSearchOpen"
                  @click="toggleSessionSearch"
                >
                  <Search class="size-3.5" :stroke-width="1.75" aria-hidden="true" />
                </IconButton>
                <IconButton
                  :disabled="!projectGroups.length"
                  :label="
                    allProjectsCollapsed
                      ? $t('workspace.expandAllProjects')
                      : $t('workspace.collapseAllProjects')
                  "
                  class="!size-6 !rounded-[6px] !border-0 !bg-transparent !shadow-none"
                  data-testid="workspace-collapse-projects"
                  @click="toggleAllProjects"
                >
                  <ChevronsUpDown
                    v-if="allProjectsCollapsed"
                    class="size-3.5"
                    :stroke-width="1.75"
                    aria-hidden="true"
                  />
                  <ChevronsDownUp v-else class="size-3.5" :stroke-width="1.75" aria-hidden="true" />
                </IconButton>
              </div>
            </div>
            <EmptyState
              v-if="!projectGroups.length"
              :title="$t('workspace.noProjects')"
              :description="$t('workspace.dropProjectHint')"
              :icon="FolderOpen"
            />
            <p
              v-else-if="!visibleProjectGroups.length"
              data-testid="workspace-projects-empty-search"
              class="px-2 py-2 text-[11.5px] text-[var(--text-tertiary)]"
            >
              {{ $t('workspace.noProjectMatches') }}
            </p>

            <div
              v-for="(group, groupIndex) in visibleProjectGroups"
              :key="group.projectKey"
              :data-testid="`workspace-project-group-${groupIndex}`"
              class="mb-2"
            >
              <div
                class="group flex h-8 items-center rounded-[10px] px-1 text-[13px]"
                :data-testid="`workspace-project-${groupIndex}`"
                :class="
                  isProjectActive(group)
                    ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                "
                @contextmenu="onProjectContextMenu(group, $event)"
              >
                <button
                  type="button"
                  class="relative flex min-w-0 flex-1 items-center gap-2 px-1 py-1 text-left"
                  :title="
                    workspace.isRootMissing(group.projectRoot)
                      ? $t('workspace.projectFolderMissing', { path: group.projectRoot })
                      : group.projectRoot
                  "
                  :aria-expanded="
                    group.sessions.length ? isProjectExpanded(group.projectKey) : undefined
                  "
                  @click="openProjectGroup(group)"
                >
                  <span class="absolute -left-2 flex size-3 items-center justify-center">
                    <ChevronRight
                      v-if="
                        group.sessions.length &&
                        isProjectCollapsed(group.projectKey) &&
                        !sessionQuery
                      "
                      class="size-3"
                      :stroke-width="1.75"
                    />
                    <ChevronDown
                      v-else-if="group.sessions.length"
                      class="size-3"
                      :stroke-width="1.75"
                    />
                  </span>
                  <FolderX
                    v-if="workspace.isRootMissing(group.projectRoot)"
                    :data-testid="`workspace-project-missing-${groupIndex}`"
                    class="size-3.5 shrink-0 text-[var(--danger)]"
                    :stroke-width="1.7"
                    :aria-label="$t('workspace.projectFolderMissingShort')"
                  />
                  <Folder v-else class="size-3.5 shrink-0" :stroke-width="1.7" />
                  <span class="min-w-0 flex-1 truncate font-medium">
                    {{ group.name }}
                  </span>
                </button>
                <Pin
                  v-if="workspace.isProjectPinned(group.projectKey)"
                  class="mr-1 size-3 shrink-0 text-[var(--text-tertiary)]"
                  :stroke-width="1.75"
                />
                <button
                  type="button"
                  class="flex size-6 shrink-0 items-center justify-center rounded text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                  :title="
                    workspace.isRootMissing(group.projectRoot)
                      ? $t('workspace.projectFolderMissingShort')
                      : $t('workspace.newSession')
                  "
                  :aria-label="`${$t('workspace.newSession')}: ${group.name}`"
                  :data-testid="`workspace-new-project-session-${groupIndex}`"
                  :disabled="workspace.isRootMissing(group.projectRoot)"
                  @click.stop="newSessionFromProject(group)"
                >
                  <Plus class="size-3.5" :stroke-width="1.75" />
                </button>
              </div>

              <div v-if="isProjectExpanded(group.projectKey)" class="ml-6 pl-1">
                <button
                  v-if="hasProjectDraft(group)"
                  type="button"
                  :data-testid="`workspace-project-draft-session-${groupIndex}`"
                  class="mb-1 flex h-8 w-full items-center gap-1.5 rounded-[10px] px-1 text-left text-[13px]"
                  :class="
                    newChatActive
                      ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  "
                  @click="openDraftSession"
                >
                  <MessageSquare class="size-3.5 shrink-0" :stroke-width="1.7" />
                  <span class="min-w-0 flex-1 truncate">{{ $t('workspace.newSession') }}</span>
                </button>
                <div v-for="session in group.sessions" :key="session.id" class="mb-1">
                  <div
                    :data-testid="`session-row-${session.id}`"
                    class="group flex h-8 items-center rounded-[10px] px-1 text-[13px]"
                    :class="
                      sessions.currentId === session.id
                        ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    "
                    @contextmenu="onContextMenu(session, $event)"
                  >
                    <button
                      v-if="session.transient"
                      type="button"
                      class="flex size-6 shrink-0 items-center justify-center rounded text-[var(--text-tertiary)] opacity-70 hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] hover:opacity-100"
                      :title="$t('common.delete')"
                      :aria-label="`${$t('common.delete')}: ${sessionTitle(session)}`"
                      @click.stop="deleteSession(session)"
                    >
                      <X class="size-3.5" :stroke-width="1.75" />
                    </button>
                    <button
                      v-if="sessionFolders(session).length > 1"
                      type="button"
                      class="flex size-6 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-hover)]"
                      :aria-label="
                        isCollapsed(session.id)
                          ? $t('workspace.expandProject')
                          : $t('workspace.collapseProject')
                      "
                      @click.stop="toggleSession(session.id)"
                    >
                      <ChevronRight
                        v-if="isCollapsed(session.id)"
                        class="size-3"
                        :stroke-width="1.75"
                      />
                      <ChevronDown v-else class="size-3" :stroke-width="1.75" />
                    </button>
                    <button
                      type="button"
                      class="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left"
                      :title="sessionTitle(session)"
                      @click="openSession(session)"
                    >
                      <GitBranch
                        v-if="session.worktreeBranch"
                        class="size-3 shrink-0 text-[var(--text-tertiary)]"
                        :stroke-width="1.75"
                      />
                      <span class="min-w-0 flex-1 truncate">{{ sessionTitle(session) }}</span>
                      <Pin
                        v-if="workspace.isSessionPinned(session.id)"
                        class="size-3 shrink-0 text-[var(--text-tertiary)]"
                        :stroke-width="1.75"
                      />
                      <span
                        v-if="running(session.id)"
                        class="size-1.5 shrink-0 rounded-full bg-[var(--success)]"
                      />
                    </button>
                  </div>

                  <div
                    v-if="sessionFolders(session).length > 1 && !isCollapsed(session.id)"
                    class="ml-5 border-l border-[var(--border-subtle)] pl-2"
                  >
                    <div
                      v-for="(folder, index) in sessionFolders(session)"
                      :key="folder.id"
                      :data-testid="`session-project-${session.id}-${index}`"
                      class="flex h-7 cursor-default items-center gap-1.5 pr-1 text-[11.5px] text-[var(--text-tertiary)]"
                      @contextmenu="onFolderContextMenu(session, folder, $event)"
                    >
                      <Folder class="size-3.5 shrink-0 opacity-80" :stroke-width="1.7" />
                      <span class="min-w-0 flex-1 truncate" :title="folder.resolvedPath">{{
                        folder.name
                      }}</span>
                      <span v-if="index === 0" class="text-[9.5px] text-[var(--text-tertiary)]">
                        {{ $t('workspace.primaryProject') }}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </template>
      <div v-else-if="activeTool === 'harness'" class="p-3" data-testid="harness-sidebar-status">
        <div
          class="relative overflow-hidden rounded-[var(--radius-md)] border border-[var(--accent-border)] bg-[var(--bg-surface)] p-3 shadow-[0_1px_8px_var(--accent-shadow,transparent)]"
        >
          <div
            class="pointer-events-none absolute -right-6 -top-6 size-16 rounded-full bg-[var(--accent-tint)] opacity-60 blur-xl"
          />
          <div class="relative flex items-start gap-2.5">
            <span
              class="flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--accent-tint)] text-[var(--accent)]"
            >
              <Gauge class="size-4" :stroke-width="1.6" />
            </span>
            <div class="min-w-0 flex-1">
              <p class="truncate text-[12px] font-semibold text-[var(--text-primary)]">
                {{ $t('workspace.harnessTitle') }}
              </p>
              <p
                class="truncate text-[9.5px] uppercase tracking-[0.08em] text-[var(--text-tertiary)]"
              >
                {{ $t('workspace.harnessPoweredBy') }}
              </p>
            </div>
            <HarnessContextGauge
              v-if="agent.state"
              :percent="agent.state.contextUsage?.percent ?? null"
              :running="agent.state.status === 'running'"
            />
          </div>
          <p class="relative mt-2.5 text-[10.5px] leading-relaxed text-[var(--text-tertiary)]">
            {{
              sessions.currentId
                ? $t('workspace.harnessInspectCurrent')
                : $t('workspace.harnessNoSessionHint')
            }}
          </p>
          <div
            v-if="agent.state"
            class="relative mt-3 flex items-center gap-2 text-[10.5px] text-[var(--text-secondary)]"
          >
            <span
              class="size-1.5 rounded-full"
              :class="
                agent.state.status === 'running'
                  ? 'animate-pulse bg-[var(--success)]'
                  : 'bg-[var(--text-disabled)]'
              "
            />
            <span class="capitalize">{{ agent.state.status }}</span>
            <span class="ml-auto font-mono text-[var(--text-tertiary)]">
              {{
                agent.state.contextUsage?.percent === null || !agent.state.contextUsage
                  ? '—'
                  : `${agent.state.contextUsage.percent.toFixed(0)}%`
              }}
            </span>
          </div>
        </div>
      </div>
    </div>

    <StarshipEngineHud
      v-if="getActiveVisualSkin(settings.settings)?.id === 'starship-cockpit'"
      :state="pet.state"
      :animated="settings.settings?.petAnimations ?? true"
    />

    <StarshipModelHud
      v-if="getActiveVisualSkin(settings.settings)?.id === 'starship-cockpit'"
      :provider-key="activeProviderKey"
      :model-id="activeModelId"
      :thinking-level="agent.thinkingLevel"
      :total-tokens="agent.sessionStats?.tokens.total ?? null"
      :message-count="agent.sessionStats?.totalMessages ?? null"
      :context-percent="agent.state?.contextUsage?.percent ?? null"
      :animated="settings.settings?.petAnimations ?? true"
    />

    <div
      v-if="dragActive"
      data-testid="project-drop-overlay"
      class="pointer-events-none absolute inset-2 z-50 flex items-center justify-center rounded-[var(--radius-md)] border border-dashed border-[var(--accent)] bg-[var(--bg-sidebar)]"
    >
      <div class="flex flex-col items-center gap-2 px-4 text-center text-[var(--text-primary)]">
        <FolderOpen class="size-7 text-[var(--accent)]" :stroke-width="1.5" />
        <p class="text-[12.5px] font-medium">{{ $t('workspace.dropProject') }}</p>
        <p class="text-[10.5px] text-[var(--text-tertiary)]">
          {{ $t('workspace.dropProjectHint') }}
        </p>
      </div>
    </div>

    <ContextMenu
      :open="Boolean(sidebarMenu)"
      :x="sidebarMenu?.x ?? 0"
      :y="sidebarMenu?.y ?? 0"
      :label="sidebarMenuLabel"
      :entries="sidebarMenuEntries"
      :test-id="sidebarMenu ? `${sidebarMenu.kind}-context-menu` : undefined"
      @close="sidebarMenu = null"
      @select="runSidebarMenuAction"
    />

    <ProjectWorkspaceDialog
      v-if="editingProject"
      v-model:name="editingName"
      :open="true"
      :folders="editingFolders"
      :saving="savingSessionFolders"
      @update:open="(open) => !open && !savingSessionFolders && (editingProject = null)"
      @add="addEditingFolder"
      @remove="removeEditingFolder"
      @save="saveEditingFolders"
    />
    <RenameDialog
      v-if="renaming"
      v-model:name="renameValue"
      :open="true"
      :title="
        $t(renaming.session ? 'workspace.renameSessionTitle' : 'workspace.renameProjectTitle')
      "
      :saving="renameSaving"
      @update:open="(open) => !open && !renameSaving && (renaming = null)"
      @save="saveRename"
    />
    <Dialog
      v-if="branchingProject"
      :open="true"
      :title="$t('workspace.createBranchTitle')"
      :description="$t('workspace.createBranchHint', { name: branchingProject.name })"
      @update:open="(open) => !open && !branchSaving && (branchingProject = null)"
    >
      <form id="project-branch-form" @submit.prevent="createProjectBranch">
        <Input
          v-model="branchName"
          :label="$t('workspace.branchName')"
          :disabled="branchSaving"
          data-testid="project-branch-name"
        />
      </form>
      <template #footer>
        <Button variant="ghost" :disabled="branchSaving" @click="branchingProject = null">
          <span>{{ $t('common.cancel') }}</span>
        </Button>
        <Button
          variant="primary"
          type="submit"
          form="project-branch-form"
          :disabled="!branchName.trim()"
          :loading="branchSaving"
        >
          <span>{{ $t('common.create') }}</span>
        </Button>
      </template>
    </Dialog>
  </aside>
</template>

<style scoped>
.workspace-control-panel {
  container: workspace-sidebar / inline-size;
}

.workspace-section-tabs {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.workspace-section-tab {
  flex-direction: row;
  gap: 6px;
  min-height: 32px;
}

.workspace-section-label {
  min-width: 0;
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
  line-height: 1.3;
  text-align: center;
  text-wrap: balance;
}

.workspace-command-actions--compact {
  padding: 0 !important;
  border: 0 !important;
  background: transparent !important;
  clip-path: none !important;
}
</style>
