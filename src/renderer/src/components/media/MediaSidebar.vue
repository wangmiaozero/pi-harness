<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  Clapperboard,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  MessageSquarePlus,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  Wand2,
  X
} from '@lucide/vue'
import { useI18n } from 'vue-i18n'
import IconButton from '@renderer/components/ui/IconButton.vue'
import EmptyState from '@renderer/components/ui/EmptyState.vue'
import ContextMenu from '@renderer/components/ui/ContextMenu.vue'
import { callApi, getApi, getErrorMessage } from '@renderer/composables/useApi'
import { useProjectInstructions } from '@renderer/composables/useProjectInstructions'
import { useMediaProjects, type MediaProject } from '@renderer/features/media-projects/store'
import { useMediaSessions, type MediaSession } from '@renderer/features/media-sessions/store'
import { usePromptStudio } from '@renderer/features/prompt-studio/store'
import type { PromptHistoryEntry } from '@renderer/features/prompt-studio/history'

/**
 * Media left panel: the prompt/image/video tabs and, per tab, its own
 * navigation. The image and video sessions are kept apart from Home's chat
 * sessions, and so is the project list: a folder imported for chat is not a
 * media destination. Folders are added here with the import button.
 */
const scope = defineModel<'session' | 'project'>('scope', { required: true })
const projectRoot = defineModel<string | null>('projectRoot', { required: true })
const props = defineProps<{ kind: 'prompt' | 'image' | 'video' }>()

const { t } = useI18n()
const sessions = useMediaSessions()
const projects = useMediaProjects()
const promptStudio = usePromptStudio()
const { openProjectInstructions } = useProjectInstructions()

const query = ref('')
const importing = ref(false)
const refreshing = ref(false)
const editingId = ref('')
const editingName = ref('')
const projectMenu = ref<{ project: MediaProject; x: number; y: number } | null>(null)

const mediaKind = computed(() => (props.kind === 'video' ? 'video' : 'image'))
const isPrompt = computed(() => props.kind === 'prompt')

const tabs = computed(() => [
  { to: '/media/prompt', label: t('promptStudio.title'), icon: Wand2, test: 'media-tab-prompt' },
  { to: '/media/image', label: t('imageStudio.title'), icon: ImageIcon, test: 'media-tab-image' },
  { to: '/media/video', label: t('videoStudio.title'), icon: Clapperboard, test: 'media-tab-video' }
])

const search = computed(() => query.value.trim().toLowerCase())

const kindSessions = computed(() => sessions.list(mediaKind.value))

const mediaSessions = computed(() =>
  kindSessions.value.filter(
    (session) => !search.value || session.name.toLowerCase().includes(search.value)
  )
)

const mediaProjects = computed(() =>
  projects.projects.filter(
    (project) =>
      !search.value ||
      project.name.toLowerCase().includes(search.value) ||
      project.root.toLowerCase().includes(search.value)
  )
)

const activeSessionId = computed(() => sessions.active[mediaKind.value] ?? null)

const projectMenuEntries = computed(() => [
  {
    type: 'action' as const,
    id: 'instructions',
    label: t('agentSettings.instructions'),
    testId: 'media-project-context-action-instructions'
  }
])

const historyEntries = computed(() =>
  promptStudio.historyEntries.filter((entry) => {
    if (!search.value) return true
    return (
      entry.description.toLowerCase().includes(search.value) ||
      entry.result.prompt.toLowerCase().includes(search.value)
    )
  })
)

function refreshNavigation(): void {
  if (isPrompt.value) {
    void promptStudio.loadHistory()
    return
  }
  sessions.ensure(mediaKind.value)
  void projects.ensureLoaded()
}

/**
 * The media list is this panel's own, so it is re-read when the window regains
 * focus and when the media pages are entered.
 */
function onWindowFocus(): void {
  if (!isPrompt.value) void projects.sync()
}

onMounted(() => {
  refreshNavigation()
  window.addEventListener('focus', onWindowFocus)
})
onBeforeUnmount(() => window.removeEventListener('focus', onWindowFocus))
watch(() => props.kind, refreshNavigation)

function selectDefaultDestination(): void {
  scope.value = 'session'
  projectRoot.value = null
}

function selectSession(id: string): void {
  sessions.select(mediaKind.value, id)
  selectDefaultDestination()
}

function createSession(): void {
  sessions.create(mediaKind.value)
  selectDefaultDestination()
}

function removeSession(id: string): void {
  sessions.remove(id)
}

/** The media tabs keep disposable sessions: clearing them leaves their files in place. */
function clearSessions(): void {
  sessions.clear(mediaKind.value)
  selectDefaultDestination()
}

function startRename(session: MediaSession): void {
  editingId.value = session.id
  editingName.value = session.name
}

function commitRename(): void {
  if (editingId.value) sessions.rename(editingId.value, editingName.value)
  editingId.value = ''
  editingName.value = ''
}

async function selectProject(root: string): Promise<void> {
  scope.value = 'project'
  projectRoot.value = root
  // A project chosen here must stay usable even when no session opened it.
  await callApi(() => getApi().workspace.allowRoot(root)).catch(() => undefined)
}

async function refresh(): Promise<void> {
  if (refreshing.value) return
  refreshing.value = true
  try {
    await projects.refresh()
  } finally {
    refreshing.value = false
  }
}

/** Adds a folder to the media list; Home's imported projects are never listed here. */
async function importProject(): Promise<void> {
  if (importing.value) return
  importing.value = true
  try {
    const root = await callApi(() => getApi().workspace.pickDirectory())
    if (!root) return
    await projects.add(root)
    await selectProject(root)
  } catch (error) {
    void getErrorMessage(error)
  } finally {
    importing.value = false
  }
}

async function removeProject(root: string): Promise<void> {
  if (projectRoot.value === root) selectDefaultDestination()
  await projects.remove(root).catch(() => undefined)
}

function onProjectContextMenu(project: MediaProject, event: MouseEvent): void {
  event.preventDefault()
  event.stopPropagation()
  projectMenu.value = { project, x: event.clientX, y: event.clientY }
}

async function runProjectMenuAction(id: string): Promise<void> {
  const menu = projectMenu.value
  projectMenu.value = null
  if (!menu) return
  if (id === 'instructions') await openProjectInstructions(menu.project.root)
}

function restoreHistory(entry: PromptHistoryEntry): void {
  void promptStudio.restoreHistory(entry)
}

function clearHistory(): void {
  void promptStudio.clearHistory()
}

function historyTitle(entry: PromptHistoryEntry): string {
  return entry.description.trim() || entry.result.prompt.trim() || t('mediaSidebar.historyUntitled')
}

function historyTime(entry: PromptHistoryEntry): string {
  return new Date(entry.createdAt).toLocaleString()
}
</script>

<template>
  <aside
    data-testid="media-sidebar"
    class="media-sidebar flex w-[260px] shrink-0 flex-col bg-[var(--bg-sidebar)]"
  >
    <nav class="media-tabs" :aria-label="t('nav.media')" role="tablist">
      <RouterLink
        v-for="tab in tabs"
        :key="tab.to"
        :to="tab.to"
        class="media-tab"
        role="tab"
        :data-testid="tab.test"
        active-class="is-active"
      >
        <component :is="tab.icon" class="size-3.5 shrink-0" :stroke-width="1.75" aria-hidden="true" />
        <span class="media-tab__label">{{ tab.label }}</span>
      </RouterLink>
    </nav>

    <div
      v-if="!isPrompt"
      class="flex min-h-[var(--height-page-header)] shrink-0 flex-wrap items-center justify-between gap-2 px-3 py-3"
    >
      <button
        type="button"
        data-testid="media-new-session"
        class="flex min-h-9 shrink-0 grow basis-auto items-center gap-2 rounded-[10px] px-1 py-2 text-left text-[13px] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
        @click="createSession"
      >
        <MessageSquarePlus class="size-4 shrink-0" :stroke-width="1.75" aria-hidden="true" />
        <span class="whitespace-nowrap">{{ $t('workspace.newSession') }}</span>
      </button>
      <div class="ml-auto flex shrink-0 items-center gap-1">
        <IconButton
          :disabled="refreshing"
          :label="$t('common.refresh')"
          class="!size-6 !rounded-[6px] !border-0 !bg-transparent !shadow-none"
          data-testid="media-refresh"
          @click="refresh"
        >
          <RefreshCw
            class="size-3.5"
            :class="refreshing ? 'animate-spin' : ''"
            :stroke-width="1.75"
          />
        </IconButton>
        <IconButton
          :disabled="importing"
          :label="$t('workspace.importProjectFolders')"
          class="!size-6 !rounded-[6px] !border-0 !bg-transparent !shadow-none"
          data-testid="media-import-project"
          @click="importProject"
        >
          <FolderOpen
            class="size-3.5"
            :class="importing ? 'animate-pulse' : ''"
            :stroke-width="1.75"
          />
        </IconButton>
      </div>
    </div>

    <div class="shrink-0 px-2 pb-2">
      <label class="media-sidebar__search">
        <Search class="size-3.5 shrink-0" :stroke-width="1.75" aria-hidden="true" />
        <input
          v-model="query"
          type="search"
          :placeholder="$t('mediaSidebar.search')"
          :aria-label="$t('mediaSidebar.search')"
          data-testid="media-sidebar-search"
        />
      </label>
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto px-2 py-2">
      <template v-if="isPrompt">
        <section data-testid="media-history-section">
          <div class="media-sidebar__heading-row">
            <p class="media-sidebar__heading">{{ $t('mediaSidebar.history') }}</p>
            <button
              v-if="historyEntries.length"
              type="button"
              class="media-sidebar__heading-action"
              data-testid="media-history-clear"
              :title="$t('mediaSidebar.historyClear')"
              :aria-label="$t('mediaSidebar.historyClear')"
              @click="clearHistory"
            >
              <Trash2 class="size-3.5" :stroke-width="1.75" aria-hidden="true" />
              <span>{{ $t('mediaSidebar.historyClearAction') }}</span>
            </button>
          </div>
          <EmptyState
            v-if="!historyEntries.length"
            :title="$t('mediaSidebar.noHistory')"
            :description="$t('mediaSidebar.historyHint')"
            :icon="Wand2"
          />
          <div
            v-for="entry in historyEntries"
            :key="entry.id"
            class="media-sidebar__history"
            :class="promptStudio.activeHistoryId === entry.id ? 'is-active' : ''"
            :data-testid="`media-history-row-${entry.id}`"
          >
            <button
              type="button"
              class="media-sidebar__history-open"
              :title="historyTitle(entry)"
              @click="restoreHistory(entry)"
            >
              <Wand2 class="size-3.5 shrink-0" :stroke-width="1.7" aria-hidden="true" />
              <span class="min-w-0 flex-1">
                <span class="media-sidebar__history-title">{{ historyTitle(entry) }}</span>
                <span class="media-sidebar__history-meta">{{ historyTime(entry) }}</span>
              </span>
            </button>
            <button
              type="button"
              class="media-sidebar__remove"
              :title="$t('mediaSidebar.historyRemove')"
              :aria-label="$t('mediaSidebar.historyRemove')"
              @click="promptStudio.removeHistory(entry.id)"
            >
              <X class="size-3.5" :stroke-width="1.75" />
            </button>
          </div>
        </section>
      </template>

      <template v-else>
        <section data-testid="media-session-section">
          <div class="media-sidebar__heading-row">
            <p class="media-sidebar__heading">{{ $t('mediaSidebar.sessions') }}</p>
            <button
              v-if="kindSessions.length"
              type="button"
              class="media-sidebar__heading-action"
              data-testid="media-session-clear"
              :title="$t('mediaSidebar.sessionClear')"
              :aria-label="$t('mediaSidebar.sessionClear')"
              @click="clearSessions"
            >
              <Trash2 class="size-3.5" :stroke-width="1.75" aria-hidden="true" />
              <span>{{ $t('mediaSidebar.sessionClearAction') }}</span>
            </button>
          </div>
          <EmptyState
            v-if="!mediaSessions.length"
            :title="$t('mediaSidebar.noSessions')"
            :description="$t('workspace.noSessionsHint')"
            :icon="MessageSquarePlus"
          />
          <div
            v-for="session in mediaSessions"
            :key="session.id"
            class="media-sidebar__row-wrap"
          >
            <input
              v-if="editingId === session.id"
              v-model="editingName"
              class="media-sidebar__rename"
              :aria-label="$t('mediaSidebar.sessions')"
              :data-testid="`media-session-rename-${session.id}`"
              @keydown.enter.prevent="commitRename"
              @keydown.esc.prevent="editingId = ''"
              @blur="commitRename"
            />
            <button
              v-else
              type="button"
              class="media-sidebar__row"
              :class="activeSessionId === session.id ? 'is-active' : ''"
              :data-testid="`media-session-row-${session.id}`"
              :title="session.name"
              :aria-pressed="activeSessionId === session.id"
              @click="selectSession(session.id)"
              @dblclick="startRename(session)"
            >
              <MessageSquarePlus
                class="size-3.5 shrink-0"
                :stroke-width="1.7"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 truncate">{{ session.name }}</span>
            </button>
            <button
              v-if="editingId !== session.id"
              type="button"
              class="media-sidebar__row-action"
              :title="$t('common.edit')"
              :aria-label="$t('common.edit')"
              @click="startRename(session)"
            >
              <Pencil class="size-3" :stroke-width="1.75" />
            </button>
            <button
              type="button"
              class="media-sidebar__row-action"
              :title="$t('common.delete')"
              :aria-label="$t('common.delete')"
              :data-testid="`media-session-delete-${session.id}`"
              @click="removeSession(session.id)"
            >
              <Trash2 class="size-3" :stroke-width="1.75" />
            </button>
          </div>
        </section>

        <section class="mt-4" data-testid="media-project-section">
          <p class="media-sidebar__heading">{{ $t('mediaSidebar.projects') }}</p>
          <EmptyState
            v-if="!mediaProjects.length"
            :title="$t('mediaSidebar.noProjects')"
            :description="$t('workspace.dropProjectHint')"
            :icon="FolderOpen"
          />
          <div v-for="project in mediaProjects" :key="project.key" class="media-sidebar__row-wrap">
            <button
              type="button"
              class="media-sidebar__row"
              :class="projectRoot === project.root ? 'is-active' : ''"
              :data-testid="`media-project-row-${project.key}`"
              :title="project.root"
              :aria-pressed="projectRoot === project.root"
              @click="selectProject(project.root)"
              @contextmenu="onProjectContextMenu(project, $event)"
            >
              <Folder class="size-3.5 shrink-0" :stroke-width="1.7" aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate">{{ project.name }}</span>
            </button>
            <button
              type="button"
              class="media-sidebar__row-action"
              :title="$t('common.delete')"
              :aria-label="$t('common.delete')"
              @click="removeProject(project.root)"
            >
              <X class="size-3" :stroke-width="1.75" />
            </button>
          </div>
          <p
            v-if="scope === 'project' && projectRoot"
            class="media-sidebar__path"
            :title="projectRoot"
            data-testid="media-project-path"
          >
            {{ projectRoot }}
          </p>
        </section>

        <p class="media-sidebar__note">
          {{ $t(`mediaSidebar.hint.${scope}`, { kind: $t(`mediaSidebar.kind.${mediaKind}`) }) }}
        </p>
      </template>
    </div>

    <ContextMenu
      :open="Boolean(projectMenu)"
      :x="projectMenu?.x ?? 0"
      :y="projectMenu?.y ?? 0"
      :label="projectMenu?.project.name ?? ''"
      :entries="projectMenu ? projectMenuEntries : []"
      test-id="media-project-context-menu"
      @close="projectMenu = null"
      @select="runProjectMenuAction"
    />
  </aside>
</template>

<style scoped>
.media-sidebar {
  border-right: 1px solid var(--border-subtle);
}
.media-tabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  flex-shrink: 0;
  padding: 10px 8px 8px;
  border-bottom: 1px solid var(--border-subtle);
}
.media-tab {
  display: inline-flex;
  min-width: 0;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 28px;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: 8px;
  color: var(--text-tertiary);
  font-size: 12px;
  transition:
    color var(--motion-fast) var(--ease-out),
    background var(--motion-fast) var(--ease-out);
}
.media-tab__label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.media-tab:hover {
  color: var(--text-primary);
  background: var(--bg-hover);
}
.media-tab.is-active {
  color: var(--text-primary);
  background: var(--bg-hover);
}
.media-sidebar__search {
  display: flex;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  width: 100%;
  height: 30px;
  padding: 0 8px;
  border-radius: 8px;
  background: var(--bg-hover);
  color: var(--text-tertiary);
}
.media-sidebar__search input {
  min-width: 0;
  flex: 1;
  border: 0;
  background: transparent;
  color: var(--text-primary);
  font-size: 12.5px;
  outline: none;
}
.media-sidebar__search input::-webkit-search-cancel-button {
  display: none;
}
.media-sidebar__heading {
  margin: 0 0 6px;
  padding: 0 8px;
  color: var(--text-tertiary);
  font-size: 11px;
  font-weight: 500;
}
/* Heading plus its one action: the action sits after the label, never beside the list. */
.media-sidebar__heading-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 20px;
}
.media-sidebar__heading-row .media-sidebar__heading {
  margin: 0;
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.media-sidebar__heading-action {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 3px;
  min-height: 20px;
  margin-left: auto;
  margin-bottom: 6px;
  padding: 0 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-tertiary);
  font-size: 11px;
  line-height: 1;
  cursor: pointer;
  transition:
    color var(--motion-fast) var(--ease-out),
    background var(--motion-fast) var(--ease-out);
}
.media-sidebar__heading-action:hover {
  color: var(--text-primary);
  background: var(--bg-hover);
}
.media-sidebar__heading-action:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}
.media-sidebar__row-wrap {
  display: flex;
  align-items: center;
  gap: 2px;
}
.media-sidebar__row {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  height: 32px;
  margin-bottom: 2px;
  padding: 0 8px;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  text-align: left;
  font-size: 12.5px;
}
.media-sidebar__row:hover {
  background: var(--bg-hover);
}
.media-sidebar__row.is-active {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.media-sidebar__row-action {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 6px;
  color: var(--text-tertiary);
  opacity: 0;
  transition: opacity var(--motion-fast) var(--ease-out);
}
.media-sidebar__row-wrap:hover .media-sidebar__row-action,
.media-sidebar__row-action:focus-visible {
  opacity: 1;
}
.media-sidebar__row-action:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.media-sidebar__rename {
  width: 100%;
  height: 32px;
  margin-bottom: 2px;
  padding: 0 8px;
  border: 1px solid var(--accent-border);
  border-radius: var(--radius-sm);
  background: var(--bg-surface);
  color: var(--text-primary);
  font-size: 12.5px;
  outline: none;
}
.media-sidebar__path {
  overflow: hidden;
  margin: 4px 8px 0;
  color: var(--text-tertiary);
  font-size: 10.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.media-sidebar__note {
  margin: 18px 8px 0;
  color: var(--text-tertiary);
  font-size: 11px;
  line-height: 1.5;
}
.media-sidebar__history {
  display: flex;
  align-items: flex-start;
  gap: 2px;
  margin-bottom: 2px;
  padding: 2px;
  border-radius: var(--radius-sm);
}
.media-sidebar__history:hover {
  background: var(--bg-hover);
}
.media-sidebar__history.is-active {
  background: var(--bg-hover);
}
.media-sidebar__history-open {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: flex-start;
  gap: 6px;
  padding: 4px 6px;
  color: var(--text-secondary);
  text-align: left;
}
.media-sidebar__history-title {
  display: block;
  overflow: hidden;
  color: var(--text-primary);
  font-size: 12.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.media-sidebar__history-meta {
  display: block;
  margin-top: 2px;
  color: var(--text-tertiary);
  font-size: 10.5px;
}
.media-sidebar__remove {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  margin-top: 2px;
  border-radius: 6px;
  color: var(--text-tertiary);
  opacity: 0;
}
.media-sidebar__history:hover .media-sidebar__remove,
.media-sidebar__remove:focus-visible {
  opacity: 1;
}
.media-sidebar__remove:hover {
  background: var(--bg-surface);
  color: var(--danger);
}
</style>
