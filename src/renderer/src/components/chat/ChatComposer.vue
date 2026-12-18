<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import {
  DropdownMenuRoot,
  DropdownMenuTrigger,
  DropdownMenuPortal,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuSeparator
} from 'reka-ui'
import WorkspaceVoiceControl from '@renderer/features/agent-settings/WorkspaceVoiceControl.vue'
import Button from '@renderer/components/ui/Button.vue'
import Dialog from '@renderer/components/ui/Dialog.vue'
import { useChatViewActive } from '@renderer/composables/chat-view-activity'
import ComposerModelPicker from './ComposerModelPicker.vue'
import { callApi, getApi, getErrorMessage } from '@renderer/composables/useApi'
import ComposerOptionMenu from './ComposerOptionMenu.vue'
import ComposerToolList from './ComposerToolList.vue'
import AgentAuraFireBorder from '@renderer/components/ui/AgentAuraFireBorder.vue'
import {
  clampThinkingLevel,
  composerThinkingLevels,
  resolveAvailableThinkingLevels
} from './thinking-levels'
import { shouldQueueComposerKey, shouldSendComposerKey } from './composer-keys'
import { useWorkspaceStore, type ChatDraftImage } from '@renderer/stores/workspace'
import { useAgentStore } from '@renderer/stores/agent'
import { useComposerQueueStore } from '@renderer/stores/composer-queue'
import { useCompactionStore } from '@renderer/stores/compaction'
import { useSessionStore } from '@renderer/stores/sessions'
import { useChatGptAccounts } from '@renderer/stores/chatgpt-accounts'
import { isSelectableChatGptModel, orderChatGptModels } from '@shared/providers/account-management'
import {
  FREE_PROVIDER_KEY,
  type FreeModelSnapshot,
  type FreeModelStatus
} from '@shared/providers/free-models'
import { getOfficialModelGroup, officialModelRank } from '@shared/providers/official-model-groups'
import { supportsFastMode } from '@shared/providers/fast-mode'
import { useModelsStore } from '@renderer/stores/models'
import { useProvidersStore } from '@renderer/stores/providers'
import { useSettingsStore } from '@renderer/stores/settings'
import { useSkillsStore } from '@renderer/stores/skills'
import type { SkillInfo } from '@shared/ipc/api-types'
import type { FileTreeEntry } from '@shared/types/workspace'
import { isToolPreset } from '@shared/workspace/tool-presets'
import {
  isBase64ImageWithinLimits,
  MAX_ATTACHED_IMAGE_BYTES,
  MAX_ATTACHED_IMAGES
} from '@shared/workspace/image-attachments'
import {
  ArrowUp,
  AtSign,
  BookOpen,
  Boxes,
  Check,
  ChevronDown,
  ChevronUp,
  Clock3,
  FileText,
  CircleOff,
  Hand,
  File as FileIcon,
  Folder,
  ImagePlus,
  ListChecks,
  LoaderCircle,
  MessageSquare,
  Minimize2,
  MoreHorizontal,
  Pencil,
  Plus,
  Square,
  ShieldCheck,
  ShieldAlert,
  Sparkles,
  SquareTerminal,
  Target,
  Trash2,
  Volume2,
  VolumeX,
  Wrench,
  X
} from '@lucide/vue'
import { isImageGenerationModel } from '@shared/models/image-model'
import {
  agentModeDirective,
  normalizeAgentMode,
  type AgentMode
} from '@shared/workspace/agent-mode'
import { PERMISSION_MODES, normalizePermissionMode } from '@shared/workspace/permission-mode'
import { usePermissionStore } from '@renderer/stores/permission'
import { parseChatSlashInput, type NativeSlashCommand } from '@shared/workspace/slash-command'
import {
  commandCompletionSuffix,
  desktopChatCommands,
  findChatCommand,
  matchChatCommands,
  mcpToolLabel,
  type ChatCommandOption
} from './composer-commands'
import { removeSkillMention } from './skill-invocation'
import ComposerMentionMenu from './ComposerMentionMenu.vue'
import { useComposerMentions, type MentionFilter, type MentionOption } from './useComposerMentions'
import {
  findActiveMention,
  moveReferences,
  referenceEnd,
  rememberProjectMention,
  type ActiveMention,
  type DraftProjectReference
} from './composer-mention'
import {
  MAX_PROJECT_REFERENCES,
  projectReferenceId,
  projectReferenceToken
} from '@shared/workspace/project-reference'

import {
  enterReferenceDirectory,
  findActiveChatReferenceMention,
  findActiveReferenceMention,
  joinReferencePath,
  normalizeReferenceDirectory,
  referenceChatOptions,
  referenceMatchOptions,
  referencePathOptions,
  removeReferenceMention,
  replaceReferenceMention,
  splitReferenceQuery,
  REFERENCE_SEARCH_MIN_LENGTH,
  type ActiveReferenceMention,
  type ReferenceChatOption,
  type ReferenceOption,
  type ReferencePathOption
} from './composer-references'
import type { ChatReference } from '@shared/workspace/chat-reference'

interface ComposerImageModelTarget {
  providerKey: string
  modelId: string
}

const props = defineProps<{
  soundEnabled: boolean
  submitting?: boolean
  pendingQueue?: { steering: readonly string[]; followUp: readonly string[] }
  /** Where the queue panel floats; without one it renders above the input band. */
  queueTarget?: HTMLElement | null
}>()
const AGENT_MODE_LABEL_KEYS: Record<AgentMode, string> = {
  agent: 'workspace.modeAgent',
  plan: 'workspace.modePlan',
  goal: 'workspace.modeGoal'
}
const ADD_MENU_MODES = ['goal', 'plan'] as const

const PERMISSION_MODE_LABEL_KEYS: Record<string, string> = {
  ask: 'workspace.permissionAsk',
  'accept-edits': 'workspace.permissionAcceptEdits',
  auto: 'workspace.permissionAuto'
}

/** Text pastes beyond this length are saved to the session temp directory. */
const LARGE_PASTE_THRESHOLD = 8_000
/** Prompt sent when the send button is pressed on an empty composer with history. */
const CONTINUE_PROMPT = 'continue'

const emit = defineEmits<{
  send: [
    imageModel: ComposerImageModelTarget | null,
    mode?: AgentMode,
    literal?: boolean,
    promptOverride?: string
  ]
  queue: [mode: AgentMode]
  viewHistory: []
  abort: []
  toggleSound: []
  unlockAudio: []
}>()
const { t } = useI18n()
const active = useChatViewActive()
const workspace = useWorkspaceStore()
const agent = useAgentStore()
const compaction = useCompactionStore()
const sessions = useSessionStore()
const models = useModelsStore()
const chatGpt = useChatGptAccounts()
const providers = useProvidersStore()
const settings = useSettingsStore()
const skills = useSkillsStore()
const fileInput = ref<HTMLInputElement | null>(null)
const editor = ref<HTMLElement | null>(null)
const inputBox = ref<HTMLElement | null>(null)
const editorFocused = ref(false)
const previewImage = ref<ChatDraftImage | null>(null)
const previewOpen = ref(false)
const addMenuOpen = ref(false)
const moreOpen = ref(false)
const dragActive = ref(false)
const pendingImageReads = reactive(new Map<string, number>())
const pendingImageCount = computed(() => pendingImageReads.get(workspace.draftKey) ?? 0)
let closingAddMenuForImagePicker = false
const modelSwitching = ref(false)
const imageModelValue = ref<string | null>(null)
const referenceMention = ref<ActiveReferenceMention | null>(null)
const referenceIndex = ref(0)
const chatReferenceMention = ref<ActiveReferenceMention | null>(null)
const chatReferenceIndex = ref(0)
const referenceEntries = ref<FileTreeEntry[]>([])
const referenceEntriesPath = ref<string | null>(null)
const referenceMatches = ref<ReferencePathOption[]>([])
const referenceLoading = ref(false)
let referenceEntryToken = 0
let referenceSearchToken = 0
let referenceSearchTimer: ReturnType<typeof setTimeout> | undefined
const skillMention = ref<ActiveMention | null>(null)
const mentionFilter = ref<MentionFilter>()
type ReferenceDraft = typeof workspace.draftReferences
const referenceUndo = new Map<string, NonNullable<ReferenceDraft>>()
const sameTextReferenceEdits = new Map<string, { states: ReferenceDraft[]; index: number }>()

const skillMenuStyle = ref<Record<string, string>>({})
const slashQuery = ref<string | null>(null)
const unknownSlash = ref(false)
const slashIndex = ref(0)
const nativeCommands = ref<NativeSlashCommand[]>([])
const loadingCommands = ref(false)
const commandDrafts = reactive(new Set<string>())
let commandRequest = 0
let commandLoad: Promise<void> | undefined
let loadedCommandSession: string | undefined
let historyCursor: {
  entries: string[]
  index: number
  draft: string
  skill: string | null
  references: typeof workspace.draftReferences
} | null = null
let dragDepth = 0
const permission = usePermissionStore()
const agentMode = ref<AgentMode>(normalizeAgentMode(settings.settings?.defaultAgentMode ?? 'agent'))
const composerQueue = useComposerQueueStore()
const queueModifier =
  typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform) ? '⌘' : 'Ctrl'
const queuedItems = computed(() => composerQueue.itemsFor(sessions.currentId))
const queuePaused = computed(() => composerQueue.isPaused(sessions.currentId))
const pendingPreviews = computed(() => {
  const directives = ADD_MENU_MODES.map(agentModeDirective)
  const preview = (message: string) => {
    const prefix = directives.find((directive) => directive && message.startsWith(directive))
    return message
      .slice(prefix?.length ?? 0)
      .trim()
      .split('\n', 1)[0]
  }
  return [
    ...(props.pendingQueue?.steering ?? []).map((message) => ({
      kind: 'steering' as const,
      text: preview(message)
    })),
    ...(props.pendingQueue?.followUp ?? []).map((message) => ({
      kind: 'followUp' as const,
      text: preview(message)
    }))
  ]
})
const queueCount = computed(() => pendingPreviews.value.length + queuedItems.value.length)
const QUEUE_PAGE_SIZE = 2
const queuePage = ref(0)
const queueRows = computed(() => [
  ...pendingPreviews.value.map((preview, index) => ({
    type: 'pending' as const,
    key: `pending-${index}`,
    ...preview
  })),
  ...queuedItems.value.map((item, index) => ({
    type: 'queued' as const,
    key: item.id,
    number: index + 1,
    item
  }))
])
const queuePageCount = computed(() =>
  Math.max(1, Math.ceil(queueRows.value.length / QUEUE_PAGE_SIZE))
)
const currentQueuePage = computed(() => Math.min(queuePage.value, queuePageCount.value - 1))
const visibleQueueRows = computed(() => {
  const start = currentQueuePage.value * QUEUE_PAGE_SIZE
  return queueRows.value.slice(start, start + QUEUE_PAGE_SIZE)
})

function flipQueuePage(step: 1 | -1) {
  queuePage.value = Math.min(Math.max(currentQueuePage.value + step, 0), queuePageCount.value - 1)
}

watch(
  () => queuedItems.value.length,
  (next, previous) => {
    // Show the page holding a message the user just queued.
    if (next > previous) queuePage.value = queuePageCount.value - 1
    else queuePage.value = currentQueuePage.value
  }
)
watch(
  () => sessions.currentId,
  () => {
    queuePage.value = 0
  }
)
function queuedPreview(text: string): string {
  return text.trim().split('\n', 1)[0]
}

function runQueued(id: string) {
  const sessionId = sessions.currentId
  if (!sessionId || inputLocked.value) return
  emit('unlockAudio')
  void composerQueue.runNow(sessionId, id)
}

function removeQueued(id: string) {
  const sessionId = sessions.currentId
  if (sessionId) composerQueue.remove(sessionId, id)
}

function editQueued(id: string) {
  const sessionId = sessions.currentId
  if (!sessionId || inputLocked.value) return
  const item = composerQueue.remove(sessionId, id)
  if (!item) return
  const current = workspace.draft
  const references = workspace.draftReferences
  const queued = item.draft.references
  const prefix = current.trim() ? `${item.draft.text}\n` : item.draft.text
  const cwd = queued?.cwd ?? references?.cwd ?? null
  workspace.setReferenceDraft(current.trim() ? prefix + current : prefix, cwd, [
    ...(queued?.items ?? []),
    ...(references?.items.map((entry) => ({ ...entry, start: entry.start + prefix.length })) ?? [])
  ])
  if (item.draft.skill && !workspace.draftSkill) workspace.draftSkill = item.draft.skill
  if (item.draft.chatRef && !workspace.draftChatRef) workspace.draftChatRef = item.draft.chatRef
  workspace.addDraftImages(item.draft.images)
  agentMode.value = item.draft.mode
  historyCursor = null
  syncEditorText()
  focus()
  setEditorSelection(item.draft.text.length)
}

function switchComposerMode(mode: AgentMode) {
  if (busy.value || inputLocked.value) return
  agentMode.value = agentMode.value === mode ? 'agent' : mode
  emit('unlockAudio')
  focus()
}

function restoreAddMenuFocus(event: Event) {
  if (closingAddMenuForImagePicker || editorFocused.value) event.preventDefault()
  closingAddMenuForImagePicker = false
}
const permissionModeValue = computed({
  get: () => permission.modeFor(sessions.currentId),
  set: (value: string) => {
    permission.setMode(sessions.currentId, normalizePermissionMode(value))
  }
})

// `runningIds` and the loaded-session snapshots are consulted per session via
// `isBusy`, so a task running in another conversation never marks this one as
// busy (e.g. showing 终止 on a session that is idle).
const busy = computed(() => agent.isBusy(sessions.currentId))
const folderMissingPath = computed(() => {
  const cwd = sessions.current?.cwd ?? workspace.currentCwd
  return workspace.isRootMissing(cwd) ? cwd : null
})
const sessionFolderMissing = computed(() => Boolean(sessions.currentId && folderMissingPath.value))
const toolsApplying = computed(() => agent.isApplyingTools(sessions.currentId))
const manualCompacting = computed(() => compaction.isRunning(sessions.currentId))
const inputLocked = computed(
  () =>
    props.submitting ||
    toolsApplying.value ||
    manualCompacting.value ||
    commandDrafts.has(workspace.draftKey) ||
    (agent.sending && agent.sendingSessionId === sessions.currentId)
)
const compactDisabled = computed(
  () =>
    !sessions.currentId ||
    busy.value ||
    inputLocked.value ||
    compaction.buttonPhase(sessions.currentId) !== 'idle'
)

function compactContext() {
  if (compactDisabled.value) return
  void compaction.requestSmartCompaction({ sessionId: sessions.currentId, force: true })
}

function onEditorFocus() {
  editorFocused.value = true
  ensureEditorTextNode()
  updateSkillMention()
}

function onEditorMouseDown(event: MouseEvent) {
  if (inputLocked.value) return
  const target = event.target as Node | null
  if (
    target &&
    (editor.value?.contains(target) || (target as Element).closest?.('button, .composer-text-area'))
  )
    return
  event.preventDefault()
  editor.value?.focus({ preventScroll: true })
  setEditorSelection(workspace.draft.length)
}

function onEditorBlur() {
  editorFocused.value = false
  referenceMention.value = null
  chatReferenceMention.value = null
  skillMention.value = null
  mentionFilter.value = undefined
  slashQuery.value = null
  unknownSlash.value = false
}

function focus() {
  editor.value?.focus({ preventScroll: true })
  void nextTick(() => setEditorSelection(workspace.draft.length))
}

defineExpose({ focus, getTextModelTarget })

const freeSnapshot = ref<FreeModelSnapshot>({
  models: [],
  fetchedAt: null,
  stale: false,
  refreshing: false,
  privacyAccepted: false,
  catalog: 'loading'
})
const pendingFreeModel = ref<{ value: string; sessionId: string | null } | null>(null)
let stopFreeModels: (() => void) | undefined

function loadFreeSnapshot() {
  void getApi()
    .freeModels?.snapshot()
    .then((snapshot) => {
      freeSnapshot.value = snapshot
    })
    .catch(() => {
      freeSnapshot.value.catalog = 'offline'
    })
}

onMounted(() => {
  const api = getApi().freeModels
  stopFreeModels = api?.onChange((snapshot) => {
    freeSnapshot.value = snapshot
  })
  loadFreeSnapshot()
  void models.loadFastMode().catch(() => {})
})

const fastValue = computed({
  get: () => models.fastMode,
  set: (enabled: boolean) => {
    void models.setFastMode(enabled).catch(() => toast.error(t('common.failed')))
  }
})
onBeforeUnmount(() => stopFreeModels?.())

async function refreshFreeModels() {
  try {
    freeSnapshot.value = await getApi().freeModels.refresh()
  } catch {
    toast.error(t('providerAccounts.freeEmpty'))
  }
}

async function acceptFreePrivacy() {
  const selection = pendingFreeModel.value
  pendingFreeModel.value = null
  try {
    freeSnapshot.value = await getApi().freeModels.acceptPrivacy()
  } catch {
    return
  }
  if (selection && selection.sessionId === sessions.currentId) modelValue.value = selection.value
}

const modelOptions = computed(() => {
  const providerNameCounts = new Map<string, number>()
  for (const { displayName } of providers.items) {
    providerNameCounts.set(displayName, (providerNameCounts.get(displayName) ?? 0) + 1)
  }
  const options: Array<{
    value: string
    label: string
    group: string
    description?: string
    disabled?: boolean
    recommendationRank?: number
    fast?: boolean
  }> = models.items
    .filter((model) => model.enabled)
    .map((model) => {
      const provider = providers.items.find((item) => item.id === model.providerId)
      const key = provider?.key ?? model.providerId
      const name = provider?.displayName || key
      const official = provider && getOfficialModelGroup(provider)
      return {
        value: `${key}/${model.modelId}`,
        label: model.displayName || model.modelId,
        group: (providerNameCounts.get(name) ?? 0) > 1 ? `${name} · ${key}` : name,
        recommendationRank:
          official && provider.enabled ? officialModelRank(official, model.modelId) : undefined,
        fast: supportsFastMode({ key, baseUrl: provider?.baseUrl }, model.modelId)
      }
    })
  for (const account of chatGpt.items) {
    if (account.routingOnly) continue
    for (const [rank, model] of orderChatGptModels(account.models).entries()) {
      if (!isSelectableChatGptModel(model)) continue
      options.push({
        value: `${account.id}/${model.id}`,
        label: model.name,
        group: `ChatGPT · ${chatGpt.displayLabel(account)}`,
        recommendationRank: rank,
        fast: supportsFastMode({ key: account.id }, model.id)
      })
    }
  }
  const group = t('providerAccounts.freeModels')
  const freeRows = [...freeSnapshot.value.models].sort((a, b) => {
    const rank = (row: typeof a) => (row.tools ? (row.status === 'available' ? 0 : 1) : 2)
    return rank(a) - rank(b)
  })
  for (const row of freeRows) {
    const status: FreeModelStatus =
      row.retryAt && row.retryAt <= Date.now() ? 'unverified' : row.status
    options.push({
      value: `${FREE_PROVIDER_KEY}/${row.id}`,
      label: row.name,
      group,
      description: [
        row.source,
        t(`providerAccounts.freeStatus.${status}`),
        ['limited', 'quota'].includes(status) && row.retryAt
          ? t('providerAccounts.freeRetryAt', { time: new Date(row.retryAt).toLocaleTimeString() })
          : '',
        freeSnapshot.value.stale ? t('providerAccounts.freeStatus.cached') : '',
        row.reasoning ? t('providerAccounts.freeThinking') : '',
        row.tools ? '' : t('providerAccounts.freeNoTools')
      ]
        .filter(Boolean)
        .join(' · '),
      disabled: !row.tools || ['region', 'limited', 'quota', 'unavailable'].includes(status)
    })
  }
  if (!options.some((option) => option.group === group && !option.disabled)) {
    options.unshift({
      value: `${FREE_PROVIDER_KEY}/__none__`,
      label: t(
        freeSnapshot.value.catalog === 'loading'
          ? 'providerAccounts.freeLoading'
          : freeSnapshot.value.catalog === 'offline'
            ? 'providerAccounts.freeOffline'
            : freeRows.some((row) => row.tools)
              ? 'providerAccounts.freeBlocked'
              : 'providerAccounts.freeEmpty'
      ),
      group,
      disabled: true
    })
  }
  return options
})

const textModelValue = computed(() => {
  if (agent.state?.model) return `${agent.state.model.provider}/${agent.state.model.id}`
  if (!sessions.currentId && models.draftFreeModel)
    return `${FREE_PROVIDER_KEY}/${models.draftFreeModel}`
  if (!sessions.currentId && chatGpt.effectiveDraftModel)
    return `${chatGpt.effectiveDraftModel.provider}/${chatGpt.effectiveDraftModel.modelId}`
  return models.active.providerKey && models.active.modelId
    ? `${models.active.providerKey}/${models.active.modelId}`
    : ''
})

function getTextModelTarget() {
  const value = textModelValue.value
  const slash = value.indexOf('/')
  if (slash > 0) return { providerKey: value.slice(0, slash), modelId: value.slice(slash + 1) }
  return undefined
}

const modelValue = computed({
  get: () => imageModelValue.value ?? textModelValue.value,
  set: async (value: string) => {
    const [provider, ...rest] = value.split('/')
    const modelId = rest.join('/')
    if (
      !provider ||
      !modelId ||
      !modelOptions.value.some((option) => option.value === value && !option.disabled)
    )
      return
    if (sessionFolderMissing.value) {
      toast.error(t('workspace.projectFolderMissing', { path: folderMissingPath.value }))
      return
    }
    if (provider === FREE_PROVIDER_KEY && !freeSnapshot.value.privacyAccepted) {
      pendingFreeModel.value = { value, sessionId: sessions.currentId }
      return
    }
    const selected = models.items.find((model) => {
      const modelProvider = providers.items.find((item) => item.id === model.providerId)
      return `${modelProvider?.key ?? model.providerId}/${model.modelId}` === value
    })
    if (isImageGenerationModel(selected)) {
      imageModelValue.value = value
      return
    }
    imageModelValue.value = null
    modelSwitching.value = true
    try {
      if (sessions.currentId) await agent.setModel(sessions.currentId, provider, modelId)
      else if (provider === FREE_PROVIDER_KEY) models.draftFreeModel = modelId
      else if (chatGpt.items.some((account) => account.id === provider)) {
        models.draftFreeModel = null
        chatGpt.draftModel = { provider, modelId }
      } else {
        if (await models.setActive(provider, modelId)) models.draftFreeModel = null
        chatGpt.draftModel = null
        chatGpt.useAccountDefault = false
      }
    } catch (cause) {
      toast.error(t('workspace.modelSwitchFailed'), { description: getErrorMessage(cause) })
    } finally {
      modelSwitching.value = false
    }
  }
})

const recommendedDefault = computed(() => {
  const account = chatGpt.items.find((entry) => entry.defaultModelId)
  if (account && chatGpt.useAccountDefault) return `${account.id}/${account.defaultModelId}`
  const { providerKey, modelId } = models.active
  return providerKey && modelId ? `${providerKey}/${modelId}` : ''
})

const selectedModel = computed(() =>
  models.items.find((model) => {
    const provider = providers.items.find((item) => item.id === model.providerId)
    const providerKey = provider?.key ?? model.providerId
    return `${providerKey}/${model.modelId}` === modelValue.value
  })
)
const selectedFreeModel = computed(() =>
  freeSnapshot.value.models.find((model) => `${FREE_PROVIDER_KEY}/${model.id}` === modelValue.value)
)
const selectedThinkingLevels = computed(
  () => selectedFreeModel.value?.thinkingLevels ?? selectedModel.value?.thinkingLevels
)
const selectedImageModel = computed(() => isImageGenerationModel(selectedModel.value))
const selectedChatGptModel = computed(
  () =>
    chatGpt.items
      .flatMap((account) => account.models.map((model) => ({ account, model })))
      .find(({ account, model }) => `${account.id}/${model.id}` === modelValue.value)?.model
)
const mentionSkills = computed(() => {
  const byName = new Map<string, SkillInfo>()
  for (const skill of skills.skills.filter((item) => item.isValid)) {
    const existing = byName.get(skill.name)
    if (!existing || skillScopeRank(skill) < skillScopeRank(existing)) {
      byName.set(skill.name, skill)
    }
  }
  return [...byName.values()]
})
const filteredMentionSkills = computed(() => {
  const query = skillMention.value?.query.trim().toLowerCase() ?? ''
  return mentionSkills.value
    .filter(
      (skill) =>
        !query ||
        skill.name.toLowerCase().includes(query) ||
        skill.description.toLowerCase().includes(query)
    )
    .sort((a, b) => {
      const aPrefix = query && a.name.toLowerCase().startsWith(query) ? 0 : 1
      const bPrefix = query && b.name.toLowerCase().startsWith(query) ? 0 : 1
      return (
        aPrefix - bPrefix || skillScopeRank(a) - skillScopeRank(b) || a.name.localeCompare(b.name)
      )
    })
    .slice(0, 6)
})
const skillMenuOpen = computed(
  () => active.value && Boolean(skillMention.value) && !selectedImageModel.value
)
const {
  groups: mentionGroups,
  options: mentionOptions,
  selected: activeMention,
  activeIndex: activeSkillIndex,
  loading: mentionsLoading,
  failed: mentionSearchFailed
} = useComposerMentions({
  open: skillMenuOpen,
  mention: skillMention,
  filter: mentionFilter,
  cwd: () => workspace.referenceCwd,
  sessionId: () => sessions.currentId,
  skills: () => filteredMentionSkills.value
})
const referenceChips = computed(() => [
  ...new Map(
    (workspace.draftReferences?.items ?? []).map((item) => [projectReferenceId(item), item])
  ).values()
])
// Codemode and deferred servers do not declare their tools to the model, so a
// tool can be listed but not active; hidden tools stay out of the menu.
const mcpTools = computed(() =>
  agent.tools.filter((tool) => tool.source === 'mcp' && tool.available !== false)
)
const referenceQuery = computed(() => referenceMention.value?.query ?? '')
/** Workspace root the picker browses; falls back to the session's working directory. */
const referenceRoot = computed(
  () => workspace.mainFolder?.resolvedPath ?? workspace.currentCwd ?? null
)
const referenceLevel = computed(() => {
  const root = referenceRoot.value
  const { dirPart, leaf } = splitReferenceQuery(referenceQuery.value)
  const directory = normalizeReferenceDirectory(dirPart)
  return {
    leaf,
    relativeDirectory: directory,
    path: root ? joinReferencePath(root, directory) : null
  }
})
const referenceLevelOptions = computed<ReferencePathOption[]>(() => {
  const root = referenceRoot.value
  const path = referenceLevel.value.path
  if (!root || !path || path !== referenceEntriesPath.value) return []
  return referencePathOptions(referenceEntries.value, {
    base: root,
    leaf: referenceLevel.value.leaf
  })
})
const chatReferenceQuery = computed(() => chatReferenceMention.value?.query ?? '')
const chatReferenceChoices = computed(() =>
  referenceChatOptions(sessions.items, chatReferenceQuery.value, sessions.currentId)
)
const chatMenuOpen = computed(
  () => active.value && Boolean(chatReferenceMention.value) && !selectedImageModel.value
)
const activeChatReference = computed<ReferenceChatOption | null>(
  () => chatReferenceChoices.value[chatReferenceIndex.value] ?? null
)
const referenceGroups = computed(() => {
  const groups: Array<{
    title: string
    options: Array<{ option: ReferenceOption; index: number }>
  }> = []
  let index = 0
  const push = (title: string, options: ReferenceOption[]) => {
    if (!options.length) return
    groups.push({ title, options: options.map((option) => ({ option, index: index++ })) })
  }
  push(t('workspace.referenceFiles'), referenceLevelOptions.value)
  push(t('workspace.referenceMatches'), referenceMatches.value)
  return groups
})
const referenceOptions = computed<ReferenceOption[]>(() =>
  referenceGroups.value.flatMap((group) => group.options.map((entry) => entry.option))
)
const referenceMenuOpen = computed(
  () => active.value && Boolean(referenceMention.value) && !selectedImageModel.value
)
const activeReference = computed(
  () =>
    referenceGroups.value.flatMap((group) => group.options)[referenceIndex.value]?.option ?? null
)
const slashMenuOpen = computed(
  () =>
    active.value && !selectedImageModel.value && (slashQuery.value !== null || unknownSlash.value)
)
const slashCommands = computed<ChatCommandOption[]>(() => {
  const selectedSession = Boolean(sessions.currentId)
  const commands: ChatCommandOption[] = desktopChatCommands.map((command) => ({
    ...command,
    source: 'desktop',
    description: t(command.descriptionKey),
    disabled:
      !selectedSession ||
      (command.name === 'compact' && compactDisabled.value) ||
      (command.name === 'name' && busy.value) ||
      (command.name === 'session' && sessions.current?.transient)
  }))
  for (const command of nativeCommands.value) {
    if (findChatCommand(commands, command.name)) continue
    const skillName = command.source === 'skill' ? command.name.replace(/^skill:/, '') : null
    commands.push({
      ...command,
      ...(skillName ? { label: skillName, aliases: [skillName] } : {}),
      disabled: command.source !== 'skill' && (busy.value || agentMode.value !== 'agent'),
      ...(command.source === 'prompt' || command.source === 'skill'
        ? { argumentHintKey: 'workspace.slashArgumentHint' }
        : {})
    })
  }
  for (const skill of mentionSkills.value) {
    const name = `skill:${skill.name}`
    if (!findChatCommand(commands, name))
      commands.push({
        name,
        label: skill.name,
        aliases: [skill.name],
        description: skill.description,
        source: 'skill'
      })
  }
  for (const tool of mcpTools.value) {
    if (findChatCommand(commands, tool.name)) continue
    commands.push({
      name: tool.name,
      label: mcpToolLabel(tool.name),
      aliases: [mcpToolLabel(tool.name)],
      description: tool.description,
      source: 'mcp',
      disabled: busy.value || agentMode.value !== 'agent' || !selectedSession
    })
  }
  return commands
})
const matchingSlashCommands = computed(() =>
  matchChatCommands(slashCommands.value, slashQuery.value ?? '')
)
const selectedSlashCommand = computed(() => matchingSlashCommands.value[slashIndex.value])
const slashCompletionSuffix = computed(() =>
  slashQuery.value !== null && !unknownSlash.value
    ? commandCompletionSuffix(selectedSlashCommand.value, slashQuery.value)
    : ''
)
/** Hint for a command that was accepted but still needs its argument. */
const slashAcceptedHint = computed(() => {
  if (slashQuery.value !== null || unknownSlash.value) return ''
  const draft = workspace.draft
  if (draft.includes('\n')) return ''
  const parsed = parseChatSlashInput(draft)
  if (!parsed || parsed.args) return ''
  if (draft.trimEnd().toLowerCase() !== `/${parsed.name}`.toLowerCase()) return ''
  const command = findChatCommand(slashCommands.value, parsed.name)
  return command?.argumentHintKey ? t(command.argumentHintKey) : ''
})
const slashInlineHint = computed<{ prefix: string; text: string } | null>(() => {
  if (slashCompletionSuffix.value)
    return { prefix: workspace.draft, text: slashCompletionSuffix.value }
  if (!slashAcceptedHint.value) return null
  return {
    prefix: workspace.draft,
    text: `${/\s$/.test(workspace.draft) ? '' : ' '}${slashAcceptedHint.value}`
  }
})
const slashArgumentHint = computed(() => {
  if (unknownSlash.value) return ''
  const key = selectedSlashCommand.value?.argumentHintKey
  return key ? t(key) : ''
})
const supportsImages = computed(
  () =>
    selectedImageModel.value ||
    (selectedFreeModel.value?.vision ??
      selectedModel.value?.vision ??
      selectedChatGptModel.value?.vision) === true
)
const hasUnsupportedImages = computed(
  () => workspace.draftImages.length > 0 && !supportsImages.value
)
const hasTooManyImageSources = computed(
  () => selectedImageModel.value && workspace.draftImages.length > 1
)
const draftEmpty = computed(() => !workspace.draft.trim())
// A conversation that already has turns accepts an empty composer as "continue".
const continuesHistory = computed(
  () =>
    draftEmpty.value &&
    !workspace.draftSkill &&
    !workspace.draftChatRef &&
    workspace.draftImages.length === 0 &&
    !selectedImageModel.value &&
    agent.messages.length > 0
)
const canSend = computed(
  () =>
    !inputLocked.value &&
    !folderMissingPath.value &&
    pendingImageCount.value === 0 &&
    workspace.canChat &&
    (selectedImageModel.value
      ? Boolean(workspace.draft.trim())
      : Boolean(
          workspace.draft.trim() ||
          workspace.draftSkill ||
          workspace.draftChatRef ||
          workspace.draftImages.length ||
          continuesHistory.value
        )) &&
    !hasUnsupportedImages.value &&
    !hasTooManyImageSources.value
)

function warnImageUnsupported() {
  toast.warning(t('workspace.imageUnsupported'))
}

function emitSend(literal = false) {
  if (
    !literal &&
    !selectedImageModel.value &&
    !workspace.draftSkill &&
    parseChatSlashInput(workspace.draft)
  ) {
    void submitSlashCommand()
    return
  }
  if (!canSend.value) return
  historyCursor = null
  slashQuery.value = null
  unknownSlash.value = false
  const value = modelValue.value
  const slash = value.indexOf('/')
  if (continuesHistory.value) {
    emit('send', null, agentMode.value, literal, CONTINUE_PROMPT)
    return
  }
  emit(
    'send',
    selectedImageModel.value && slash > 0
      ? { providerKey: value.slice(0, slash), modelId: value.slice(slash + 1) }
      : null,
    agentMode.value,
    ...(literal ? ([true] as const) : [])
  )
}

/** Cmd/Ctrl+Enter queues behind a running task; with nothing to wait for it sends right away. */
function queueDraft() {
  if (hasUnsupportedImages.value) {
    warnImageUnsupported()
    return
  }
  if (hasTooManyImageSources.value) {
    toast.warning(t('workspace.imageLimit', { count: 1 }))
    return
  }
  const slash = !workspace.draftSkill && parseChatSlashInput(workspace.draft)
  const queueable =
    Boolean(sessions.currentId) &&
    !selectedImageModel.value &&
    !slash &&
    !continuesHistory.value &&
    (busy.value || queuedItems.value.length > 0)
  if (!queueable) {
    if (canSend.value || slash) emitSend()
    return
  }
  if (!canSend.value) return
  historyCursor = null
  slashQuery.value = null
  unknownSlash.value = false
  emit('queue', agentMode.value)
}

function loadSlashCommands(): Promise<void> | undefined {
  const id = sessions.currentId
  if (!id || !getApi().agent?.listSlashCommands) return
  if (commandLoad) return commandLoad
  const generation = ++commandRequest
  loadingCommands.value = true
  commandLoad = callApi(() => getApi().agent.listSlashCommands(id))
    .then((commands) => {
      if (generation !== commandRequest) return
      nativeCommands.value = commands
      loadedCommandSession = id
    })
    .catch(() => {
      if (generation === commandRequest) nativeCommands.value = []
    })
    .finally(() => {
      if (generation !== commandRequest) return
      loadingCommands.value = false
      commandLoad = undefined
    })
  return commandLoad
}

function selectSlashCommand(command: ChatCommandOption) {
  if (command.disabled) {
    toast.warning(t('workspace.slashUnavailable'))
    return
  }
  // An MCP tool is a Pi tool rather than a slash command: ask Pi to call it.
  if (command.source === 'mcp') {
    workspace.draft = `${t('workspace.mcpToolInstruction', { tool: command.name })} `
    slashQuery.value = null
    unknownSlash.value = false
    referenceMention.value = null
    chatReferenceMention.value = null
    syncEditorText()
    focus()
    return
  }
  workspace.draft = `/${command.name} `
  slashQuery.value = null
  unknownSlash.value = false
  skillMention.value = null
  syncEditorText()
  focus()
}

async function submitSlashCommand() {
  const original = workspace.draft
  const parsed = parseChatSlashInput(original)
  const key = workspace.draftKey
  const id = sessions.currentId
  if (!parsed || commandDrafts.has(key)) return
  let command = findChatCommand(slashCommands.value, parsed.name)
  if (!command && id && (commandLoad || loadedCommandSession !== id)) {
    await loadSlashCommands()
    if (workspace.draftKey !== key || workspace.draft !== original || commandDrafts.has(key)) return
    command = findChatCommand(slashCommands.value, parsed.name)
  }
  if (!command) {
    unknownSlash.value = true
    syncSkillMenu()
    return
  }
  if (command.disabled) {
    toast.warning(t('workspace.slashUnavailable'))
    return
  }
  if (command.source === 'mcp') {
    if (!canSend.value) return
    historyCursor = null
    slashQuery.value = null
    unknownSlash.value = false
    const instruction = t('workspace.mcpToolInstruction', { tool: command.name })
    workspace.draft = [instruction, parsed.args].filter(Boolean).join(' ')
    syncEditorText()
    emit('send', null, agentMode.value)
    return
  }
  if (command.source === 'skill' && parsed.name !== command.name) {
    workspace.draft = [`/${command.name}`, parsed.args].filter(Boolean).join(' ')
    syncEditorText()
  }
  if (command.source === 'skill' || command.source === 'prompt') {
    if (!canSend.value) return
    historyCursor = null
    slashQuery.value = null
    unknownSlash.value = false
    emit('send', null, agentMode.value)
    return
  }
  if (!id || workspace.draftImages.length) {
    toast.warning(t('workspace.slashUnavailable'))
    return
  }
  if (
    (command.name === 'name' && (!parsed.args.trim() || parsed.args.length > 256)) ||
    (command.name === 'session' && parsed.args)
  ) {
    toast.warning(
      t(command.name === 'name' ? 'workspace.slashRenameHint' : 'workspace.slashNoArguments')
    )
    return
  }
  commandDrafts.add(key)
  slashQuery.value = null
  unknownSlash.value = false
  try {
    if (command.source === 'extension') {
      await callApi(() => getApi().agent.runSlashCommand(id, command.name, parsed.args))
    } else if (command.name === 'compact') {
      const result = await compaction.requestSmartCompaction({
        sessionId: id,
        force: true,
        instruction: parsed.args
      })
      if (result.status === 'failed' || result.status === 'declined') return
    } else if (command.name === 'name') {
      await callApi(() => getApi().sessions.rename(id, parsed.args.trim()))
      await sessions.refresh(true)
    } else if (command.name === 'session') {
      emit('viewHistory')
    }
    if (workspace.draftKey === key && workspace.draft === original) workspace.draft = ''
  } catch (error) {
    if (workspace.draftKey === key) toast.error(getErrorMessage(error))
  } finally {
    commandDrafts.delete(key)
  }
}

function skillScopeRank(skill: SkillInfo): number {
  if (skill.scope === 'project') return 0
  if (skill.scope === 'global') return 1
  if (skill.scope === 'shared') return 2
  return 3
}

function skillScopeLabel(skill: SkillInfo): string {
  if (skill.scope === 'project') return t('skills.packageScopeProject')
  return ''
}

function syncSkillMenu() {
  const element = inputBox.value
  if (!element) return
  const rect = element.getBoundingClientRect()
  const gutter = 8
  const availableWidth = Math.max(0, window.innerWidth - gutter * 2)
  const width = Math.min(Math.max(320, Math.round(rect.width)), 560, availableWidth)
  const left = Math.min(
    Math.max(gutter, Math.round(rect.left)),
    Math.max(gutter, window.innerWidth - width - gutter)
  )
  const above = Math.max(0, rect.top - gutter * 2)
  const below = Math.max(0, window.innerHeight - rect.bottom - gutter * 2)
  const placeAbove = above >= 224 || above >= below
  skillMenuStyle.value = {
    ...(placeAbove
      ? { bottom: `${window.innerHeight - rect.top + gutter}px` }
      : { top: `${rect.bottom + gutter}px` }),
    left: `${left}px`,
    width: `${width}px`,
    maxHeight: `${Math.min(224, placeAbove ? above : below)}px`
  }
}

async function loadReferenceEntries(path: string | null) {
  if (!path) {
    referenceEntries.value = []
    referenceEntriesPath.value = null
    return
  }
  if (path === referenceEntriesPath.value) return
  referenceEntriesPath.value = path
  const cached = workspace.fileChildren[path]
  referenceEntries.value = cached ?? []
  if (cached) return
  const token = ++referenceEntryToken
  referenceLoading.value = true
  try {
    const entries = await workspace.loadDirectory(path)
    if (token === referenceEntryToken) referenceEntries.value = entries
  } catch {
    if (token === referenceEntryToken) {
      referenceEntries.value = []
      referenceEntriesPath.value = null
    }
  } finally {
    if (token === referenceEntryToken) referenceLoading.value = false
  }
}

function loadReferenceMatches(query: string) {
  const root = referenceRoot.value
  const leaf = splitReferenceQuery(query).leaf.trim()
  if (referenceSearchTimer) clearTimeout(referenceSearchTimer)
  referenceSearchTimer = undefined
  const token = ++referenceSearchToken
  if (!root || leaf.length < REFERENCE_SEARCH_MIN_LENGTH) {
    referenceMatches.value = []
    return
  }
  // Search walks the workspace, so wait for typing to settle before asking Main.
  referenceSearchTimer = setTimeout(() => {
    referenceSearchTimer = undefined
    void workspace
      .searchFiles(leaf)
      .then((hits) => {
        if (token !== referenceSearchToken) return
        referenceMatches.value = referenceMatchOptions(hits, {
          base: root,
          leaf,
          shown: referenceEntries.value.map((entry) => entry.path)
        })
      })
      .catch(() => {
        if (token === referenceSearchToken) referenceMatches.value = []
      })
  }, 150)
}

function loadReferenceList(query: string) {
  void loadReferenceEntries(referenceLevel.value.path)
  loadReferenceMatches(query)
}

// MCP servers connect after the session starts, so a tool list read at load time can
// miss their tools for the whole session. Reload it whenever the menu opens.
function ensureMcpTools() {
  const id = sessions.currentId
  if (!id || agent.toolsLoading) return
  void agent.refreshTools(id)
}

function updateSkillMention(value = workspace.draft, cursor = editorSelection()?.end ?? null) {
  if (selectedImageModel.value) {
    skillMention.value = null
    referenceMention.value = null
    chatReferenceMention.value = null
    slashQuery.value = null
    return
  }
  const query =
    !workspace.draftSkill && cursor === value.length
      ? /^\/([\p{L}\p{N}_.:-]*)$/u.exec(value)?.[1]
      : undefined
  const opening = slashQuery.value === null && query !== undefined
  slashQuery.value = query ?? null
  if (query !== undefined) {
    skillMention.value = null
    referenceMention.value = null
    chatReferenceMention.value = null
    syncSkillMenu()
    if (opening) {
      void loadSlashCommands()
      ensureMcpTools()
    }
    return
  }
  chatReferenceMention.value = findActiveChatReferenceMention(value, cursor)
  if (referenceMention.value) referenceMention.value = findActiveReferenceMention(value, cursor)
  if (referenceMention.value || chatReferenceMention.value) {
    skillMention.value = null
    mentionFilter.value = undefined
    syncSkillMenu()
    return
  }
  const mention = findActiveMention(value, cursor)
  const onReference = workspace.draftReferences?.items.some((item) => item.start === mention?.start)
  if (!mention || onReference) mentionFilter.value = undefined
  skillMention.value = onReference ? null : mention
  if (skillMention.value) syncSkillMenu()
}

/** Clipboard payloads can arrive with CRLF endings; the draft keeps plain "\n". */
function normalizeEditorText(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}

function editorTextValue(): string {
  return normalizeEditorText(editor.value?.textContent ?? '')
}

let appliedDraft = ''
function syncEditorText() {
  const element = editor.value
  if (!element) return
  const draft = workspace.draft
  // A session switch can flush a stale sync while the focused editor already
  // holds newer text that has not reached the store yet.
  if (document.activeElement === element && appliedDraft === draft && editorTextValue() !== draft)
    return
  if (editorTextValue() !== draft) {
    element.textContent = draft
    referenceUndo.clear()
    sameTextReferenceEdits.clear()
  }
  appliedDraft = draft
}

function ensureEditorTextNode(): Text {
  const element = editor.value
  if (!element) return document.createTextNode('')
  const existing = [...element.childNodes].find(
    (node): node is Text => node.nodeType === Node.TEXT_NODE
  )
  if (existing) return existing
  const text = document.createTextNode('')
  element.append(text)
  return text
}

function offsetWithinDraft(node: Node, offset: number): number {
  const root = editor.value
  if (!root) return 0
  if (!root.contains(node) && node !== root) {
    return workspace.draft.length
  }
  const range = document.createRange()
  range.selectNodeContents(root)
  try {
    range.setEnd(node, offset)
  } catch {
    return workspace.draft.length
  }
  return normalizeEditorText(range.toString()).length
}

function editorSelection(): { start: number; end: number } | null {
  const selection = window.getSelection()
  const root = editor.value
  if (!selection?.rangeCount || !root) return null
  const anchor = offsetWithinDraft(selection.anchorNode ?? root, selection.anchorOffset)
  const focusOffset = offsetWithinDraft(selection.focusNode ?? root, selection.focusOffset)
  return { start: Math.min(anchor, focusOffset), end: Math.max(anchor, focusOffset) }
}

function textPosition(offset: number): { node: Node; offset: number } {
  const root = editor.value
  const fallback = ensureEditorTextNode()
  if (!root) return { node: fallback, offset: 0 }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let remaining = Math.max(0, Math.min(offset, workspace.draft.length))
  let node = walker.nextNode()
  while (node) {
    const length = node.textContent?.length ?? 0
    if (remaining <= length) return { node, offset: remaining }
    remaining -= length
    node = walker.nextNode()
  }
  return { node: fallback, offset: fallback.length }
}

function setEditorSelection(start: number, end = start) {
  const selection = window.getSelection()
  if (!selection || !editor.value) return
  const from = textPosition(start)
  const to = textPosition(end)
  const range = document.createRange()
  range.setStart(from.node, from.offset)
  range.setEnd(to.node, to.offset)
  selection.removeAllRanges()
  selection.addRange(range)
}

function replaceEditorSelection(rawText: string) {
  if (inputLocked.value) return
  const text = normalizeEditorText(rawText)
  historyCursor = null
  unknownSlash.value = false
  const selection = editorSelection() ?? {
    start: workspace.draft.length,
    end: workspace.draft.length
  }
  const references = workspace.draftReferences
  workspace.setReferenceDraft(
    `${workspace.draft.slice(0, selection.start)}${text}${workspace.draft.slice(selection.end)}`,
    references?.cwd ?? null,
    moveReferences(references?.items ?? [], selection.start, selection.end, text.length)
  )
  syncEditorText()
  const cursor = selection.start + text.length
  setEditorSelection(cursor)
  updateSkillMention(workspace.draft, cursor)
}

/**
 * Soft line break for Shift+Enter. Chromium keeps raw "\n" text nodes in an
 * unusable editing state: the caret sits after the break, but the next typed
 * character lands before it (and long drafts forced a full content rewrite).
 * Its native line-break command keeps the caret and the edit target in sync.
 */
function insertEditorLineBreak() {
  if (inputLocked.value) return
  historyCursor = null
  unknownSlash.value = false
  const element = editor.value
  const inserted =
    Boolean(element) &&
    document.activeElement === element &&
    typeof document.execCommand === 'function' &&
    document.execCommand('insertLineBreak')
  if (!inserted) {
    replaceEditorSelection('\n')
    return
  }
  // Record the DOM text before updating the store so the draft sync watcher
  // never rewrites the editor while the user is typing.
  appliedDraft = editorTextValue()
  workspace.draft = appliedDraft
}

function onComposerInput(event?: Event) {
  if (inputLocked.value) return
  historyCursor = null
  unknownSlash.value = false
  const text = editorTextValue()
  const key = text.replaceAll('\u00a0', ' ')
  const inputType = event instanceof InputEvent ? event.inputType : ''
  const direction = inputType === 'historyUndo' ? -1 : inputType === 'historyRedo' ? 1 : 0
  const sameText =
    direction && key === workspace.draft.replaceAll('\u00a0', ' ')
      ? sameTextReferenceEdits.get(key)
      : undefined
  const nextIndex = sameText ? sameText.index + direction : -1
  const undo = direction ? referenceUndo.get(key) : undefined
  rememberUndoReferences()
  if (sameText && nextIndex >= 0 && nextIndex < sameText.states.length) {
    sameText.index = nextIndex
    const snapshot = sameText.states[nextIndex]
    workspace.setReferenceDraft(text, snapshot?.cwd ?? null, snapshot?.items ?? [])
  } else if (undo) workspace.setReferenceDraft(text, undo.cwd, undo.items)
  else workspace.draft = text
  if (event instanceof InputEvent && event.isComposing) {
    referenceMention.value = null
    chatReferenceMention.value = null
    skillMention.value = null
    slashQuery.value = null
    return
  }
  updateSkillMention(workspace.draft, editorSelection()?.end ?? workspace.draft.length)
}

function inFirstEditorLine(offset: number): boolean {
  if (offset === 0) return true
  if (workspace.draft.slice(0, offset).includes('\n')) return false
  const range = document.createRange()
  const first = textPosition(0)
  range.setStart(first.node, first.offset)
  range.collapse(true)
  const start = range.getBoundingClientRect()
  const caret = textPosition(offset)
  range.setStart(caret.node, caret.offset)
  range.collapse(true)
  const current = range.getBoundingClientRect()
  return start.height > 0 && current.height > 0 && Math.abs(current.top - start.top) < 1
}

function navigateInputHistory(direction: -1 | 1, offset: number): boolean {
  if (historyCursor && offset !== workspace.draft.length) historyCursor = null
  if (!historyCursor) {
    if (direction === 1 || !inFirstEditorLine(offset)) return false
    const entries = agent.historyInputsFor(sessions.currentId)
    if (!entries.length) return false
    historyCursor = {
      entries,
      index: entries.length,
      draft: workspace.draft,
      skill: workspace.draftSkill,
      references: workspace.draftReferences
    }
  }
  const history = historyCursor
  history.index = Math.max(0, history.index + direction)
  if (history.index >= history.entries.length) {
    workspace.setReferenceDraft(
      history.draft,
      history.references?.cwd ?? null,
      history.references?.items ?? []
    )
    workspace.draftSkill = history.skill
    historyCursor = null
  } else {
    workspace.setReferenceDraft(history.entries[history.index], null, [])
    workspace.draftSkill = null
  }
  syncEditorText()
  setEditorSelection(workspace.draft.length)
  return true
}

function enterReferenceLevel(option: ReferencePathOption) {
  const mention = referenceMention.value
  if (!mention) return
  const next = enterReferenceDirectory(workspace.draft, mention, option.reference)
  workspace.draft = next.text
  void nextTick(() => {
    syncEditorText()
    editor.value?.focus({ preventScroll: true })
    setEditorSelection(next.cursor)
    updateSkillMention(workspace.draft, next.cursor)
  })
}

function selectReference(option: ReferenceOption) {
  const mention = referenceMention.value
  if (!mention) return
  if (option.kind === 'directory') {
    enterReferenceLevel(option)
    return
  }
  const replacement = replaceReferenceMention(workspace.draft, mention, option.reference)
  workspace.draft = replacement.text
  referenceMention.value = null
  void nextTick(() => {
    syncEditorText()
    editor.value?.focus({ preventScroll: true })
    setEditorSelection(replacement.cursor)
  })
}

function selectChatReference(option: ReferenceChatOption) {
  const mention = chatReferenceMention.value
  if (!mention) return
  const reference: ChatReference = { id: option.id, title: option.label, path: option.path }
  const replacement = removeReferenceMention(workspace.draft, mention)
  workspace.draft = replacement.text
  workspace.draftChatRef = reference
  chatReferenceMention.value = null
  void nextTick(() => {
    syncEditorText()
    editor.value?.focus({ preventScroll: true })
    setEditorSelection(replacement.cursor)
  })
}

function removeChatReference() {
  if (inputLocked.value) return
  workspace.draftChatRef = null
  void nextTick(() => {
    editor.value?.focus({ preventScroll: true })
    setEditorSelection(0)
  })
}

function selectSkill(skill: SkillInfo) {
  const mention = skillMention.value
  if (!mention) return
  const replacement = removeSkillMention(workspace.draft, mention)
  workspace.draft = replacement.text
  workspace.draftSkill = skill.name
  if (workspace.referenceCwd)
    rememberProjectMention(workspace.referenceCwd, { kind: 'skill', name: skill.name })
  skillMention.value = null
  void nextTick(() => {
    syncEditorText()
    editor.value?.focus({ preventScroll: true })
    setEditorSelection(replacement.cursor)
  })
}

function removeSelectedSkill() {
  if (inputLocked.value) return
  workspace.draftSkill = null
  void nextTick(() => {
    editor.value?.focus({ preventScroll: true })
    setEditorSelection(0)
  })
}

function rememberUndoReferences() {
  const snapshot = workspace.draftReferences
  if (!snapshot) return
  if (referenceUndo.size >= 32) referenceUndo.delete(referenceUndo.keys().next().value!)
  referenceUndo.set(workspace.draft.replaceAll('\u00a0', ' '), snapshot)
}

function editReferenceText(
  start: number,
  end: number,
  insertion: string,
  cwd: string | null,
  picked?: DraftProjectReference
) {
  const text = workspace.draft
  const before = workspace.draftReferences
  const references = moveReferences(before?.items ?? [], start, end, insertion.length)
  if (picked) references.push(picked)
  const next = text.slice(0, start) + insertion + text.slice(end)
  rememberUndoReferences()
  editor.value?.focus({ preventScroll: true })
  setEditorSelection(start, end)
  // Chromium keeps the edit in the editor's native undo stack.
  const changed = document.execCommand?.(insertion ? 'insertText' : 'delete', false, insertion)
  workspace.setReferenceDraft(next, cwd, references)
  // An exact completion can select a reference without changing its spelling.
  // Chromium emits historyUndo/historyRedo for that edit with identical text.
  if (changed && picked && next === text) {
    const key = text.replaceAll('\u00a0', ' ')
    const existing = sameTextReferenceEdits.get(key)
    const states = existing ? existing.states.slice(0, existing.index + 1) : [before]
    states.push(workspace.draftReferences)
    if (sameTextReferenceEdits.size >= 32) {
      sameTextReferenceEdits.delete(sameTextReferenceEdits.keys().next().value!)
    }
    sameTextReferenceEdits.set(key, { states, index: states.length - 1 })
  }
  // Chromium can render a trailing space as NBSP. Replacing the DOM here
  // would clear the native edit history even though the text is equivalent.
  if (editorTextValue().replaceAll('\u00a0', ' ') === next.replaceAll('\u00a0', ' ')) {
    appliedDraft = next
  } else {
    syncEditorText()
  }
  setEditorSelection(start + insertion.length)
  skillMention.value = null
  mentionFilter.value = undefined
  rememberUndoReferences()
}

function selectMention(choice: MentionOption) {
  if (inputLocked.value) return
  if (choice.kind === 'skill') {
    selectSkill(choice.skill)
    return
  }
  const mention = skillMention.value
  const cwd = workspace.referenceCwd
  if (!mention || !cwd) return
  const existing = workspace.draftReferences
  if (existing && existing.cwd !== cwd) {
    toast.warning(t('workspace.mentionOtherProject'))
    return
  }
  const reference = { kind: choice.kind, path: choice.path, start: mention.start }
  const duplicate = existing?.items.some((item) => projectReferenceId(item) === choice.id)
  if (duplicate) {
    editReferenceText(mention.start, mention.end, '', cwd)
    return
  }
  if ((existing?.items.length ?? 0) >= MAX_PROJECT_REFERENCES) {
    toast.warning(t('workspace.mentionLimit', { count: MAX_PROJECT_REFERENCES }))
    return
  }
  const suffix = workspace.draft.slice(mention.end)
  const spacer = !suffix || !/^\s/u.test(suffix) ? ' ' : ''
  editReferenceText(
    mention.start,
    mention.end,
    projectReferenceToken(reference) + spacer,
    cwd,
    reference
  )
  rememberProjectMention(cwd, { kind: reference.kind, path: reference.path })
}

function removeProjectReference(reference: DraftProjectReference) {
  if (inputLocked.value) return
  editReferenceText(
    reference.start,
    referenceEnd(reference),
    '',
    workspace.draftReferences?.cwd ?? null
  )
}

function openSkillMention(filter: MentionFilter = 'skill') {
  emit('unlockAudio')
  const element = editor.value
  if (!element) return
  mentionFilter.value = filter
  if (skillMention.value) {
    element.focus({ preventScroll: true })
    syncSkillMenu()
    return
  }

  const selection = editorSelection()
  const start = selection?.start ?? workspace.draft.length
  const end = selection?.end ?? start
  const prefix = workspace.draft.slice(0, start)
  const insertion = prefix && !/\s$/.test(prefix) ? ' @' : '@'
  workspace.draft = `${prefix}${insertion}${workspace.draft.slice(end)}`
  const cursor = start + insertion.length
  void nextTick(() => {
    syncEditorText()
    element.focus({ preventScroll: true })
    setEditorSelection(cursor)
    mentionFilter.value = filter
    updateSkillMention(workspace.draft, cursor)
  })
}

function openReferenceMention() {
  emit('unlockAudio')
  const element = editor.value
  if (!element) return
  if (referenceMention.value) {
    element.focus({ preventScroll: true })
    syncSkillMenu()
    return
  }

  const selection = editorSelection()
  const start = selection?.start ?? workspace.draft.length
  const end = selection?.end ?? start
  const prefix = workspace.draft.slice(0, start)
  const insertion = prefix && !/\s$/.test(prefix) ? ' @' : '@'
  workspace.draft = `${prefix}${insertion}${workspace.draft.slice(end)}`
  const cursor = start + insertion.length
  void nextTick(() => {
    syncEditorText()
    element.focus({ preventScroll: true })
    setEditorSelection(cursor)
    referenceMention.value = findActiveReferenceMention(workspace.draft, cursor)
    updateSkillMention(workspace.draft, cursor)
  })
}

// A slash command owns the whole draft, so only an empty composer gets a literal
// "/". With a draft in place the menu still opens and a chosen command replaces it.
function openSlashCommandMention() {
  emit('unlockAudio')
  const element = editor.value
  if (slashMenuOpen.value) {
    element?.focus({ preventScroll: true })
    syncSkillMenu()
    return
  }

  unknownSlash.value = false
  skillMention.value = null
  referenceMention.value = null
  chatReferenceMention.value = null
  const empty = !workspace.draft.trim()
  if (empty) workspace.draft = '/'
  void nextTick(() => {
    if (empty) {
      syncEditorText()
      element?.focus({ preventScroll: true })
      setEditorSelection(1)
    } else {
      element?.focus({ preventScroll: true })
    }
    // Focus fires the editor's own mention sync, which clears a slash query that
    // does not come from a literal "/" draft, so open the menu afterwards.
    slashQuery.value = ''
    syncSkillMenu()
    void loadSlashCommands()
    ensureMcpTools()
  })
}

function openChatReferenceMention() {
  emit('unlockAudio')
  const element = editor.value
  if (!element) return
  if (chatReferenceMention.value) {
    element.focus({ preventScroll: true })
    syncSkillMenu()
    return
  }

  const selection = editorSelection()
  const start = selection?.start ?? workspace.draft.length
  const end = selection?.end ?? start
  const prefix = workspace.draft.slice(0, start)
  const insertion = prefix && !/\s$/.test(prefix) ? ' #' : '#'
  workspace.draft = `${prefix}${insertion}${workspace.draft.slice(end)}`
  const cursor = start + insertion.length
  void nextTick(() => {
    syncEditorText()
    element.focus({ preventScroll: true })
    setEditorSelection(cursor)
    updateSkillMention(workspace.draft, cursor)
  })
}

const thinkingStops = computed(() =>
  composerThinkingLevels(
    (selectedFreeModel.value?.reasoning ??
      selectedModel.value?.reasoning ??
      selectedChatGptModel.value?.reasoning) === false
      ? ['none']
      : resolveAvailableThinkingLevels(selectedThinkingLevels.value)
  )
)
const thinkingLabels = computed(() =>
  Object.fromEntries(
    Object.entries(selectedFreeModel.value ? {} : (selectedThinkingLevels.value ?? {}))
      .filter(
        (entry): entry is [string, string] =>
          typeof entry[1] === 'string' && Boolean(entry[1].trim())
      )
      .map(([level, value]) => [level === 'off' ? 'none' : level, value])
  )
)

const thinkingValue = computed({
  get: () => clampThinkingLevel(agent.thinkingLevel, thinkingStops.value),
  set: async (value: string) => {
    const level = clampThinkingLevel(value, thinkingStops.value)
    if (level === agent.thinkingLevel) return
    try {
      if (sessions.currentId) await agent.setThinking(sessions.currentId, level)
      else {
        agent.thinkingLevel = level
        agent.rememberComposerSelection(null)
      }
    } catch (cause) {
      const message =
        cause && typeof cause === 'object' && 'message' in cause
          ? String(cause.message)
          : String(cause)
      toast.error(t('workspace.changeThinking'), { description: message })
    }
  }
})
const showComposerFire = computed(
  () => thinkingValue.value === 'ultra' && (settings.settings?.composerFireEnabled ?? false)
)

watch(thinkingStops, (levels) => {
  const next = clampThinkingLevel(agent.thinkingLevel, levels)
  if (next !== agent.thinkingLevel) thinkingValue.value = next
})

const toolsMenuOpen = ref(false)
const customToolsOpen = ref(false)
const toolsMenu = ref<InstanceType<typeof ComposerOptionMenu> | null>(null)
const customToolList = ref<InstanceType<typeof ComposerToolList> | null>(null)
const toolOptions = computed(() => [
  { value: 'none', label: 'off', description: t('workspace.toolsNone'), icon: CircleOff },
  {
    value: 'read-only',
    label: 'read-only',
    description: t('workspace.toolsReadOnly'),
    icon: BookOpen
  },
  { value: 'default', label: 'default', description: t('workspace.toolsDefault'), icon: Wrench },
  { value: 'full', label: 'full', description: t('workspace.toolsFull'), icon: Boxes },
  {
    value: 'custom',
    label: t('workspace.toolsCustom'),
    description: t(
      sessions.currentId ? 'workspace.toolsCustomDescription' : 'workspace.toolsCustomNeedsSession'
    ),
    icon: ListChecks,
    disabled: !sessions.currentId
  }
])

async function refreshToolList(): Promise<boolean> {
  const sessionId = sessions.currentId
  return !!sessionId && (await agent.refreshTools(sessionId, true)) !== null
}

function setCustomTools(names: string[]) {
  if (sessions.currentId) void agent.setTools(sessions.currentId, 'custom', names)
}

function openCustomTools() {
  if (!sessions.currentId) return
  customToolsOpen.value = true
  void agent.setTools(sessions.currentId, 'custom')
}

function focusCustomToolSearch(event: Event) {
  if (!customToolList.value) return
  event.preventDefault()
  customToolList.value.focusSearch()
}

function restoreToolMenuFocus(event: Event) {
  event.preventDefault()
  if (active.value) toolsMenu.value?.focus()
}

watch(
  () => sessions.currentId,
  () => {
    toolsMenuOpen.value = false
    customToolsOpen.value = false
  }
)
watch(
  () => agent.toolsError,
  (error) => {
    if (error && !customToolsOpen.value) toast.error(error)
  }
)

const toolPreset = computed({
  get: () => (sessions.currentId ? agent.activePreset() : agent.toolPreset),
  set: async (value: string) => {
    if (!isToolPreset(value)) return
    if (value === 'custom') {
      openCustomTools()
    } else if (sessions.currentId) {
      await agent.setTools(sessions.currentId, value)
    } else {
      agent.toolPreset = value
      agent.rememberComposerSelection(null)
      await settings.patch({ defaultToolPreset: value })
    }
  }
})

function onKeydown(e: KeyboardEvent) {
  if (inputLocked.value) {
    e.preventDefault()
    return
  }
  if (e.isComposing || e.keyCode === 229) return
  if (slashMenuOpen.value) {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      slashQuery.value = null
      unknownSlash.value = false
      return
    }
    if (
      (e.key === 'ArrowUp' || e.key === 'ArrowDown') &&
      !e.shiftKey &&
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey
    ) {
      e.preventDefault()
      const count = matchingSlashCommands.value.length
      if (count)
        slashIndex.value = (slashIndex.value + (e.key === 'ArrowDown' ? 1 : -1) + count) % count
      return
    }
    if (
      !e.shiftKey &&
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      (e.key === 'Tab' || e.key === 'Enter')
    ) {
      const choice = matchingSlashCommands.value[slashIndex.value]
      if (unknownSlash.value && e.key === 'Tab') {
        e.preventDefault()
        emitSend(true)
        return
      }
      if (!unknownSlash.value && slashQuery.value !== null && choice) {
        e.preventDefault()
        selectSlashCommand(choice)
        return
      }
    }
  }
  if (skillMenuOpen.value) {
    if (
      (e.key === 'ArrowDown' || e.key === 'ArrowUp') &&
      !e.shiftKey &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault()
      const count = mentionOptions.value.length
      if (count) {
        activeSkillIndex.value =
          e.key === 'ArrowDown'
            ? (activeSkillIndex.value + 1) % count
            : (activeSkillIndex.value - 1 + count) % count
      }
      return
    }
    if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
      e.preventDefault()
      if (activeMention.value) selectMention(activeMention.value)
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      skillMention.value = null
      mentionFilter.value = undefined
      return
    }
  }
  if (referenceMenuOpen.value && !e.isComposing && e.keyCode !== 229) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const count = referenceOptions.value.length
      if (count) {
        referenceIndex.value =
          e.key === 'ArrowDown'
            ? (referenceIndex.value + 1) % count
            : (referenceIndex.value - 1 + count) % count
      }
      return
    }
    if ((e.key === 'Enter' || e.key === 'Tab') && activeReference.value) {
      e.preventDefault()
      selectReference(activeReference.value)
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      referenceMention.value = null
      return
    }
  }
  if (chatMenuOpen.value && !e.isComposing && e.keyCode !== 229) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const count = chatReferenceChoices.value.length
      if (count) {
        chatReferenceIndex.value =
          e.key === 'ArrowDown'
            ? (chatReferenceIndex.value + 1) % count
            : (chatReferenceIndex.value - 1 + count) % count
      }
      return
    }
    if ((e.key === 'Enter' || e.key === 'Tab') && activeChatReference.value) {
      e.preventDefault()
      selectChatReference(activeChatReference.value)
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      chatReferenceMention.value = null
      return
    }
  }
  const selection = editorSelection()
  if (
    !slashMenuOpen.value &&
    !skillMenuOpen.value &&
    !referenceMenuOpen.value &&
    !chatMenuOpen.value &&
    !e.shiftKey &&
    !e.altKey &&
    !e.ctrlKey &&
    !e.metaKey &&
    selection &&
    selection.start === selection.end &&
    (e.key === 'ArrowUp' || e.key === 'ArrowDown') &&
    navigateInputHistory(e.key === 'ArrowUp' ? -1 : 1, selection.start)
  ) {
    e.preventDefault()
    return
  }
  if (
    e.key === 'Backspace' &&
    workspace.draftChatRef &&
    selection?.start === 0 &&
    selection.end === 0
  ) {
    e.preventDefault()
    removeChatReference()
    return
  }
  if (
    e.key === 'Backspace' &&
    workspace.draftSkill &&
    selection?.start === 0 &&
    selection.end === 0
  ) {
    e.preventDefault()
    removeSelectedSkill()
    return
  }
  if (e.key === 'Enter' && e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault()
    insertEditorLineBreak()
    return
  }
  if (shouldQueueComposerKey(e)) {
    e.preventDefault()
    queueDraft()
    return
  }
  if (shouldSendComposerKey(e)) {
    e.preventDefault()
    if (hasUnsupportedImages.value) warnImageUnsupported()
    else if (hasTooManyImageSources.value) toast.warning(t('workspace.imageLimit', { count: 1 }))
    else if (canSend.value || parseChatSlashInput(workspace.draft)) emitSend()
  }
  if (e.key === 'Escape' && busy.value) {
    e.preventDefault()
    emit('abort')
  }
  if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
    void nextTick(() => updateSkillMention())
  }
}

function previewSource(image: ChatDraftImage): string {
  return `data:${image.mimeType};base64,${image.data}`
}

function openPreview(image: ChatDraftImage) {
  previewImage.value = image
  previewOpen.value = true
}

function readImage(file: File): Promise<ChatDraftImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      const separator = result.indexOf(',')
      const data = separator >= 0 ? result.slice(separator + 1) : ''
      const attachment = { data, mimeType: file.type }
      if (!isBase64ImageWithinLimits(attachment)) {
        reject(new Error('invalid-image'))
        return
      }
      resolve({
        id: crypto.randomUUID(),
        name: file.name || t('workspace.pastedImage'),
        size: file.size,
        type: 'image',
        ...attachment
      })
    }
    reader.onerror = () => reject(reader.error ?? new Error('image-read-failed'))
    reader.readAsDataURL(file)
  })
}

async function processImageFiles(files: File[]) {
  if (inputLocked.value) return
  if (!supportsImages.value) {
    warnImageUnsupported()
    return
  }
  const imageFiles = files.filter((file) => file.type.startsWith('image/'))
  if (!imageFiles.length) {
    if (files.length) toast.warning(t('workspace.imageOnly'))
    return
  }
  const supportedFiles = selectedImageModel.value
    ? imageFiles.filter((file) => ['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
    : imageFiles
  if (supportedFiles.length < imageFiles.length) {
    toast.warning(t('models.imageUnsupportedType'))
  }

  const withinSize = supportedFiles.filter((file) => file.size <= MAX_ATTACHED_IMAGE_BYTES)
  if (withinSize.length < supportedFiles.length) {
    toast.warning(t('workspace.imageTooLarge', { size: MAX_ATTACHED_IMAGE_BYTES / 1024 / 1024 }))
  }
  const imageLimit = selectedImageModel.value ? 1 : MAX_ATTACHED_IMAGES
  const draftKey = workspace.draftKey
  const remaining = Math.max(0, imageLimit - workspace.draftImages.length - pendingImageCount.value)
  if (remaining === 0) {
    toast.warning(t('workspace.imageLimit', { count: imageLimit }))
    return
  }
  const accepted = withinSize.slice(0, remaining)
  if (accepted.length < withinSize.length) {
    toast.warning(t('workspace.imageLimit', { count: imageLimit }))
  }
  if (!accepted.length) return

  pendingImageReads.set(draftKey, pendingImageCount.value + accepted.length)
  try {
    const results = await Promise.allSettled(accepted.map(readImage))
    const images = results.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value] : []
    )
    workspace.addDraftImages(images, draftKey)
    if (images.length < results.length) toast.error(t('workspace.imageReadFailed'))
  } finally {
    const pending = (pendingImageReads.get(draftKey) ?? 0) - accepted.length
    if (pending > 0) pendingImageReads.set(draftKey, pending)
    else pendingImageReads.delete(draftKey)
  }
}

function chooseImages() {
  if (inputLocked.value) return
  emit('unlockAudio')
  if (!supportsImages.value) {
    warnImageUnsupported()
    return
  }
  const input = fileInput.value
  if (!input) return
  // The picker returns focus to the editor. Do not let the closing menu
  // schedule its own focus restoration while the picker is still open.
  closingAddMenuForImagePicker = true
  input.click()
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  if (!files.length || inputLocked.value) return
  void processImageFiles(files)
  focus()
}

function onFileCancel() {
  if (active.value && !inputLocked.value) focus()
}
async function savePastedToSession(files: File[]): Promise<string[] | null> {
  try {
    const payload = await Promise.all(
      files.map(async (file) => ({
        name: file.name || undefined,
        mimeType: file.type || undefined,
        data: await file.arrayBuffer()
      }))
    )
    const result = await getApi().paste.save({ sessionId: sessions.currentId, files: payload })
    return result.files.map((file) => file.path)
  } catch {
    toast.error(t('workspace.pasteSaveFailed'))
    return null
  }
}

function onPaste(event: ClipboardEvent) {
  if (inputLocked.value) {
    event.preventDefault()
    return
  }
  const items = Array.from(event.clipboardData?.items ?? [])
  const imageFiles = items
    .filter((item) => item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null)
  const otherFiles = items
    .filter((item) => item.kind === 'file' && !item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null)
  const text = event.clipboardData?.getData('text/plain') ?? ''
  if (imageFiles.length) {
    event.preventDefault()
    void processImageFiles(imageFiles)
    return
  }
  if (otherFiles.length) {
    event.preventDefault()
    void savePastedToSession(otherFiles).then((paths) => {
      if (!paths?.length) return
      replaceEditorSelection(paths.join('\n'))
      toast.success(t('workspace.filesPasted', { count: paths.length }))
    })
    return
  }
  if (Array.from(text).length > LARGE_PASTE_THRESHOLD) {
    event.preventDefault()
    const file = new File([text], `pasted-text-${Date.now()}.txt`, { type: 'text/plain' })
    void savePastedToSession([file]).then((paths) => {
      if (!paths?.length) return
      replaceEditorSelection(paths[0])
      toast.success(t('workspace.largeTextPasted', { name: paths[0].split(/[\\/]/).pop() }))
    })
    return
  }
  // Plain text keeps the browser's own paste path: it normalizes line endings
  // and leaves a caret that can be typed after a trailing line break. Writing
  // textContent by hand instead put the next typed character in front of the
  // pasted text.
}

function draggedFiles(event: DragEvent): File[] {
  return Array.from(event.dataTransfer?.files ?? [])
}

function onDragEnter(event: DragEvent) {
  if (!Array.from(event.dataTransfer?.items ?? []).some((item) => item.type.startsWith('image/')))
    return
  event.preventDefault()
  dragDepth += 1
  dragActive.value = true
}

function onDragOver(event: DragEvent) {
  if (!Array.from(event.dataTransfer?.items ?? []).some((item) => item.kind === 'file')) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
}

function onDragLeave() {
  dragDepth = Math.max(0, dragDepth - 1)
  if (dragDepth === 0) dragActive.value = false
}

function onDrop(event: DragEvent) {
  const files = draggedFiles(event)
  dragDepth = 0
  dragActive.value = false
  if (!files.length) return
  event.preventDefault()
  if (inputLocked.value) return
  void processImageFiles(files)
  if (!editorFocused.value) focus()
}

function onSoundToggle() {
  emit('unlockAudio')
  emit('toggleSound')
}

watch(
  () => workspace.referenceCwd,
  () => void skills.fetchSkills(),
  { immediate: true }
)

watch(
  () => [workspace.draftKey, workspace.draft] as const,
  () => void nextTick(syncEditorText),
  { immediate: true }
)

watch(
  () => referenceMention.value?.query,
  (query) => {
    referenceIndex.value = 0
    if (query !== undefined) loadReferenceList(query)
  }
)

watch(referenceMenuOpen, (open) => {
  if (open) void nextTick(syncSkillMenu)
})

watch(
  () => chatReferenceMention.value?.query,
  () => {
    chatReferenceIndex.value = 0
  }
)

watch(chatMenuOpen, (open) => {
  if (open) void nextTick(syncSkillMenu)
})

watch(
  () => chatReferenceChoices.value.length,
  (count) => {
    if (chatReferenceIndex.value >= count) chatReferenceIndex.value = 0
  }
)

watch(chatReferenceIndex, (index) => {
  void nextTick(() =>
    document
      .getElementById(`composer-chat-reference-${index}`)
      ?.scrollIntoView?.({ block: 'nearest' })
  )
})

watch(referenceRoot, () => {
  referenceEntryToken++
  referenceEntries.value = []
  referenceEntriesPath.value = null
  referenceMatches.value = []
})

watch(
  () => referenceOptions.value.length,
  (count) => {
    if (referenceIndex.value >= count) referenceIndex.value = 0
  }
)

watch(referenceIndex, (index) => {
  void nextTick(() =>
    document.getElementById(`composer-reference-${index}`)?.scrollIntoView?.({ block: 'nearest' })
  )
})

watch(activeSkillIndex, (index) => {
  if (skillMenuOpen.value)
    void nextTick(() =>
      document.getElementById(`composer-skill-${index}`)?.scrollIntoView?.({ block: 'nearest' })
    )
})

watch(skillMenuOpen, (open, _, onCleanup) => {
  if (!open) return
  void nextTick(syncSkillMenu)
  const closeOnOutsidePointer = (event: PointerEvent) => {
    const target = event.target
    if (
      target instanceof Node &&
      !inputBox.value?.contains(target) &&
      !document.getElementById('composer-skill-listbox')?.contains(target)
    ) {
      skillMention.value = null
      mentionFilter.value = undefined
    }
  }
  window.addEventListener('pointerdown', closeOnOutsidePointer, true)
  onCleanup(() => {
    window.removeEventListener('pointerdown', closeOnOutsidePointer, true)
  })
})

watch(slashQuery, () => {
  slashIndex.value = 0
})
watch(slashIndex, (index) => {
  void nextTick(() =>
    document.getElementById(`composer-slash-${index}`)?.scrollIntoView?.({ block: 'nearest' })
  )
})
watch(
  () => workspace.draftKey,
  () => {
    historyCursor = null
    referenceUndo.clear()
    sameTextReferenceEdits.clear()
    skillMention.value = null
    referenceMention.value = null
    chatReferenceMention.value = null
    mentionFilter.value = undefined
    slashQuery.value = null
    unknownSlash.value = false
    nativeCommands.value = []
    loadingCommands.value = false
    commandLoad = undefined
    loadedCommandSession = undefined
    commandRequest++
  }
)

watch(selectedImageModel, (selected) => {
  if (selected) {
    skillMention.value = null
    referenceMention.value = null
    chatReferenceMention.value = null
    slashQuery.value = null
    unknownSlash.value = false
    workspace.draftSkill = null
    workspace.draftChatRef = null
  }
})

watch(active, (visible) => {
  if (visible) return
  skillMention.value = null
  referenceMention.value = null
  chatReferenceMention.value = null
  slashQuery.value = null
  unknownSlash.value = false
  historyCursor = null
  previewOpen.value = false
  customToolsOpen.value = false
  addMenuOpen.value = false
  moreOpen.value = false
})

onMounted(() => {
  void chatGpt.load().catch(() => {})
  syncEditorText()
  window.addEventListener('resize', syncSkillMenu)
  window.addEventListener('scroll', syncSkillMenu, true)
})

onBeforeUnmount(() => {
  if (referenceSearchTimer) clearTimeout(referenceSearchTimer)
  window.removeEventListener('resize', syncSkillMenu)
  window.removeEventListener('scroll', syncSkillMenu, true)
})
</script>

<template>
  <div
    data-testid="chat-composer"
    data-snow-surface="composer"
    data-snow-content
    class="command-console relative overflow-visible bg-[var(--composer-surround,var(--bg-workspace))] px-4 py-3 transition-colors min-[1080px]:pr-[132px]"
    :class="[
      dragActive ? 'bg-[var(--accent-tint)] shadow-[inset_0_0_0_1px_var(--accent)]' : '',
      showComposerFire ? 'command-console--ultra' : ''
    ]"
    @dragenter="onDragEnter"
    @dragover="onDragOver"
    @dragleave="onDragLeave"
    @drop="onDrop"
  >
    <Teleport :to="queueTarget ?? 'body'" :disabled="!queueTarget">
      <section
        v-if="queueCount"
        data-testid="composer-queue"
        :aria-label="$t('workspace.harnessQueue')"
        class="composer-queue pointer-events-auto mb-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-raised)] text-xs shadow-[var(--shadow-popover)]"
      >
        <div
          class="flex items-center gap-1.5 px-3 pb-1 pt-2 font-medium text-[var(--text-secondary)]"
        >
          <Clock3 aria-hidden="true" class="size-3.5" />
          <span>{{ $t('workspace.harnessQueue') }}</span>
          <span class="tabular-nums text-[var(--text-tertiary)]">{{ queueCount }}</span>
          <span class="ml-auto flex items-center gap-2">
            <span
              v-if="queuePaused"
              data-testid="composer-queue-paused"
              class="inline-flex items-center gap-1 font-normal text-[var(--text-tertiary)]"
              :title="$t('workspace.queuePausedHint')"
            >
              <Hand aria-hidden="true" class="size-3" />
              {{ $t('workspace.queuePaused') }}
            </span>
            <span
              v-if="queuePageCount > 1"
              data-testid="composer-queue-pager"
              class="inline-flex items-center gap-0.5 font-normal text-[var(--text-tertiary)]"
            >
              <span data-testid="composer-queue-page" class="mr-0.5 tabular-nums">
                {{ currentQueuePage + 1 }}/{{ queuePageCount }}
              </span>
              <button
                type="button"
                data-testid="composer-queue-prev"
                class="inline-flex size-5 items-center justify-center rounded-[var(--radius-sm)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                :aria-label="$t('workspace.queuePrevPage')"
                :title="$t('workspace.queuePrevPage')"
                :disabled="currentQueuePage === 0"
                @click="flipQueuePage(-1)"
              >
                <ChevronUp aria-hidden="true" class="size-3.5" />
              </button>
              <button
                type="button"
                data-testid="composer-queue-next"
                class="inline-flex size-5 items-center justify-center rounded-[var(--radius-sm)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                :aria-label="$t('workspace.queueNextPage')"
                :title="$t('workspace.queueNextPage')"
                :disabled="currentQueuePage >= queuePageCount - 1"
                @click="flipQueuePage(1)"
              >
                <ChevronDown aria-hidden="true" class="size-3.5" />
              </button>
            </span>
          </span>
        </div>
        <ol
          data-testid="composer-queue-list"
          class="space-y-px px-1.5 pb-1.5"
          :class="{ 'composer-queue-list--paged': queuePageCount > 1 }"
        >
          <template v-for="row in visibleQueueRows" :key="row.key">
            <li
              v-if="row.type === 'pending'"
              data-testid="composer-pending-item"
              class="flex h-7 items-center gap-2 rounded-[var(--radius-sm)] px-1.5 text-[var(--text-secondary)]"
            >
              <LoaderCircle aria-hidden="true" class="size-3 shrink-0 animate-spin" />
              <span class="min-w-0 flex-1 truncate">
                {{ row.text || $t('workspace.harnessArtifactType.image') }}
              </span>
              <span class="shrink-0 text-[10.5px] text-[var(--text-tertiary)]">
                {{
                  $t(
                    row.kind === 'steering' ? 'workspace.queueSteering' : 'workspace.queueFollowUp'
                  )
                }}
              </span>
            </li>
            <li
              v-else
              data-testid="composer-queue-item"
              class="group flex h-7 items-center gap-2 rounded-[var(--radius-sm)] px-1.5 hover:bg-[var(--bg-hover)]"
            >
              <span class="w-3 shrink-0 text-right tabular-nums text-[var(--text-tertiary)]">
                {{ row.number }}
              </span>
              <span
                class="min-w-0 flex-1 truncate text-[var(--text-primary)]"
                :title="row.item.request.displayText"
              >
                {{
                  queuedPreview(row.item.request.displayText) ||
                  $t('workspace.harnessArtifactType.image')
                }}
              </span>
              <span
                v-if="row.item.draft.images.length"
                class="inline-flex shrink-0 items-center gap-0.5 tabular-nums text-[var(--text-tertiary)]"
              >
                <ImagePlus aria-hidden="true" class="size-3" />
                {{ row.item.draft.images.length }}
              </span>
              <span
                class="flex shrink-0 items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
              >
                <button
                  type="button"
                  data-testid="composer-queue-run"
                  class="inline-flex size-6 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-raised)] hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
                  :aria-label="$t('workspace.queueRunNow')"
                  :title="$t('workspace.queueRunNow')"
                  :disabled="inputLocked"
                  @click="runQueued(row.item.id)"
                >
                  <ArrowUp aria-hidden="true" class="size-3.5" :stroke-width="2" />
                </button>
                <button
                  type="button"
                  data-testid="composer-queue-edit"
                  class="inline-flex size-6 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-raised)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                  :aria-label="$t('workspace.queueEdit')"
                  :title="$t('workspace.queueEdit')"
                  :disabled="inputLocked"
                  @click="editQueued(row.item.id)"
                >
                  <Pencil aria-hidden="true" class="size-3" />
                </button>
                <button
                  type="button"
                  data-testid="composer-queue-remove"
                  class="inline-flex size-6 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-raised)] hover:text-[var(--danger)]"
                  :aria-label="$t('workspace.queueRemove')"
                  :title="$t('workspace.queueRemove')"
                  @click="removeQueued(row.item.id)"
                >
                  <Trash2 aria-hidden="true" class="size-3" />
                </button>
              </span>
            </li>
          </template>
        </ol>
      </section>
    </Teleport>
    <div class="composer-band">
      <div
        class="cockpit-only command-console-label mb-1 font-[family-name:var(--font-mono)] text-[8px] font-semibold tracking-[0.2em] text-[var(--accent)]"
      >
        COMMAND CONSOLE
      </div>
      <input
        ref="fileInput"
        type="file"
        accept="image/*"
        multiple
        class="hidden"
        @change="onFileChange"
        @cancel="onFileCancel"
      />
      <div v-if="workspace.draftImages.length" class="mb-2 flex flex-wrap gap-2">
        <div
          v-for="image in workspace.draftImages"
          :key="image.id"
          class="group relative size-14 shrink-0"
        >
          <button
            type="button"
            class="block size-14 overflow-hidden rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface-raised)] focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)]"
            :title="$t('workspace.previewImage')"
            @click="openPreview(image)"
          >
            <img :src="previewSource(image)" :alt="image.name" class="size-full object-cover" />
          </button>
          <button
            type="button"
            class="absolute -right-1 -top-1 inline-flex size-4 items-center justify-center rounded-full border border-[var(--border-default)] bg-[var(--bg-surface-raised)] text-[var(--text-secondary)] shadow-[var(--shadow-sm)] hover:text-[var(--danger)]"
            :title="$t('workspace.removeImage')"
            :aria-label="$t('workspace.removeImage')"
            :disabled="inputLocked"
            @click="workspace.removeDraftImage(image.id)"
          >
            <X aria-hidden="true" class="size-2.5" :stroke-width="2" />
          </button>
        </div>
      </div>
      <p
        v-if="folderMissingPath"
        data-testid="composer-folder-missing"
        role="alert"
        class="mb-2 flex items-start gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-[11.5px] text-[var(--danger)]"
      >
        <CircleOff aria-hidden="true" class="mt-px size-3.5 shrink-0" />
        <span class="min-w-0 break-words">
          {{ $t('workspace.projectFolderMissing', { path: folderMissingPath }) }}
        </span>
      </p>
      <p v-if="hasUnsupportedImages" class="mb-2 text-[11px] text-[var(--danger)]">
        {{ $t('workspace.imageUnsupported') }}
      </p>
      <p v-else-if="hasTooManyImageSources" class="mb-2 text-[11px] text-[var(--danger)]">
        {{ $t('workspace.imageLimit', { count: 1 }) }}
      </p>
      <div
        ref="inputBox"
        class="command-console-input relative overflow-hidden rounded-[var(--radius-composer)] border border-[var(--composer-border)] bg-[var(--composer-bg)] shadow-[var(--composer-shadow)] transition-[border-color,box-shadow] duration-[var(--motion-fast)] ease-[var(--ease-out)]"
        :class="{
          'command-console-input--ultra': showComposerFire,
          'composer-focused': editorFocused
        }"
        :aria-busy="busy"
        @mousedown="onEditorMouseDown"
      >
        <div
          class="composer-text-area relative z-10 w-full cursor-text whitespace-pre-wrap break-words bg-transparent text-[14px] leading-[1.65] text-[var(--text-primary)]"
          data-testid="composer-text-scroll"
        >
          <span
            v-if="workspace.draftSkill"
            data-testid="composer-skill-chip"
            contenteditable="false"
            class="mr-1 inline-flex h-6 max-w-[70%] translate-y-[1px] items-center gap-1 rounded-full border border-[var(--accent-border)] bg-[var(--accent-tint)] pl-2 pr-1 align-baseline font-[family-name:var(--font-mono)] text-[11px] font-medium leading-none text-[var(--accent)]"
          >
            <span class="truncate">@{{ workspace.draftSkill }}</span>
            <button
              type="button"
              tabindex="-1"
              class="inline-flex size-4 shrink-0 items-center justify-center rounded-full hover:bg-[var(--bg-hover)]"
              :title="`${$t('common.delete')} @${workspace.draftSkill}`"
              :aria-label="`${$t('common.delete')} @${workspace.draftSkill}`"
              :disabled="inputLocked"
              @mousedown.prevent
              @click.stop="removeSelectedSkill"
            >
              <X aria-hidden="true" class="size-2.5" :stroke-width="2" />
            </button>
          </span>
          <span
            v-if="workspace.draftChatRef"
            data-testid="composer-chat-reference"
            contenteditable="false"
            :title="workspace.draftChatRef.path"
            class="mr-1 inline-flex h-6 max-w-[70%] translate-y-[1px] items-center gap-1 rounded-full border border-[var(--accent-border)] bg-[var(--accent-tint)] pl-2 pr-1 align-baseline font-[family-name:var(--font-mono)] text-[11px] font-medium leading-none text-[var(--accent)]"
          >
            <span class="truncate">#{{ workspace.draftChatRef.title }}</span>
            <button
              type="button"
              tabindex="-1"
              class="inline-flex size-4 shrink-0 items-center justify-center rounded-full hover:bg-[var(--bg-hover)]"
              :title="`${$t('common.delete')} #${workspace.draftChatRef.title}`"
              :aria-label="`${$t('common.delete')} #${workspace.draftChatRef.title}`"
              :disabled="inputLocked"
              @mousedown.prevent
              @click.stop="removeChatReference"
            >
              <X aria-hidden="true" class="size-2.5" :stroke-width="2" />
            </button>
          </span>
          <div v-if="referenceChips.length" class="mb-1 flex min-w-0 flex-wrap gap-1">
            <span
              v-for="reference in referenceChips"
              :key="projectReferenceId(reference)"
              :title="reference.path"
              data-testid="composer-reference-chip"
              class="inline-flex max-w-full items-center gap-1 rounded-[var(--radius-xs)] bg-[var(--accent-tint)] px-1.5 text-xs text-[var(--accent)]"
            >
              <component
                :is="reference.kind === 'directory' ? Folder : FileIcon"
                class="size-3 shrink-0"
                aria-hidden="true"
              />
              <span class="truncate">{{
                reference.kind === 'directory'
                  ? reference.path + '/'
                  : reference.path.split('/').at(-1)
              }}</span>
              <button
                type="button"
                :disabled="inputLocked"
                :aria-label="`${$t('common.delete')} ${reference.path}`"
                class="inline-flex size-5 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-hover)]"
                @click="removeProjectReference(reference)"
              >
                <X class="size-3" aria-hidden="true" />
              </button>
            </span>
          </div>
          <div
            ref="editor"
            data-testid="composer-editor"
            :role="slashMenuOpen || skillMenuOpen || referenceMenuOpen || chatMenuOpen ? 'combobox' : 'textbox'"
            :contenteditable="inputLocked ? 'false' : 'plaintext-only'"
            :aria-disabled="Boolean(inputLocked)"
            :aria-busy="Boolean(inputLocked)"
            :tabindex="inputLocked ? -1 : 0"
            :aria-multiline="slashMenuOpen || skillMenuOpen || referenceMenuOpen || chatMenuOpen ? undefined : 'true'"
            :aria-label="$t('workspace.composerPlaceholder')"
            :aria-expanded="slashMenuOpen || skillMenuOpen || referenceMenuOpen || chatMenuOpen ? 'true' : undefined"
            :aria-controls="
              slashMenuOpen
                ? 'composer-slash-listbox'
                : skillMenuOpen
                  ? 'composer-skill-listbox'
                  : referenceMenuOpen
                    ? 'composer-reference-listbox'
                    : chatMenuOpen
                      ? 'composer-chat-reference-listbox'
                      : undefined
            "
            :aria-activedescendant="
              slashMenuOpen && unknownSlash
                ? 'composer-slash-literal'
                : slashMenuOpen && matchingSlashCommands[slashIndex]
                  ? `composer-slash-${slashIndex}`
                  : skillMenuOpen && activeMention
                    ? `composer-skill-${activeSkillIndex}`
                    : referenceMenuOpen && activeReference
                      ? `composer-reference-${referenceIndex}`
                      : chatMenuOpen && activeChatReference
                        ? `composer-chat-reference-${chatReferenceIndex}`
                        : undefined
            "
            aria-autocomplete="list"
            :data-placeholder="$t('workspace.composerPlaceholder')"
            :data-empty="!workspace.draft && !workspace.draftSkill && !workspace.draftChatRef ? 'true' : 'false'"
            class="composer-editor min-w-[1px] whitespace-pre-wrap break-words outline-none"
            @focus="onEditorFocus"
            @blur="onEditorBlur"
            @keydown="onKeydown"
            @input="onComposerInput"
            @compositionend="onComposerInput"
            @click="updateSkillMention()"
            @keyup.left.right.home.end="updateSkillMention()"
            @paste="onPaste"
          ></div>
          <span
            v-if="slashInlineHint"
            aria-hidden="true"
            data-testid="composer-slash-ghost"
            class="pointer-events-none absolute left-[var(--composer-padding)] top-[var(--composer-padding)] whitespace-pre text-[14px] leading-[1.65] text-[var(--text-tertiary)]"
            ><span class="invisible">{{ slashInlineHint.prefix }}</span
            ><span data-testid="composer-slash-ghost-text">{{ slashInlineHint.text }}</span></span
          >
        </div>
        <Teleport to="body">
          <div
            v-if="slashMenuOpen"
            id="composer-slash-listbox"
            data-testid="composer-slash-menu"
            role="listbox"
            :aria-label="t('workspace.slashCommands')"
            class="fixed z-[125] max-h-[224px] overflow-y-auto rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface-raised)]/95 p-1 shadow-[var(--shadow-popover)] backdrop-blur-xl"
            :style="skillMenuStyle"
            @mousedown.prevent
          >
            <template v-if="unknownSlash">
              <p role="status" class="px-2 py-1 text-xs text-[var(--text-secondary)]">
                {{ t('workspace.slashUnknown') }}
              </p>
              <button
                id="composer-slash-literal"
                type="button"
                role="option"
                aria-selected="true"
                class="w-full rounded-[var(--radius-xs)] bg-[var(--accent-tint)] px-2 py-1 text-left text-xs text-[var(--text-primary)]"
                @click="emitSend(true)"
              >
                {{ t('workspace.slashSendLiteral') }}
              </button>
            </template>
            <template v-else>
              <button
                v-for="(command, index) in matchingSlashCommands"
                :id="`composer-slash-${index}`"
                :key="command.name"
                type="button"
                role="option"
                :aria-selected="index === slashIndex"
                :aria-disabled="command.disabled || undefined"
                class="flex min-h-9 w-full items-center gap-2 rounded-[var(--radius-xs)] px-2 py-1 text-left text-xs outline-none"
                :class="[
                  index === slashIndex ? 'bg-[var(--accent-tint)]' : '',
                  command.disabled ? 'text-[var(--text-tertiary)]' : 'text-[var(--text-primary)]'
                ]"
                @mouseenter="slashIndex = index"
                @click="selectSlashCommand(command)"
              >
                <span class="min-w-0 flex-1 truncate">
                  <span v-if="command.source === 'mcp'" class="font-medium">/{{ command.label }}</span>
                  <span v-else class="font-medium">/{{ command.name }}</span>
                  <span v-if="command.source === 'skill' && command.label" class="ml-2">/{{ command.label }}</span>
                  <span v-if="command.description" class="ml-2 text-[var(--text-secondary)]">{{
                    command.description
                  }}</span>
                </span>
                <span class="shrink-0 text-[var(--text-tertiary)]">{{
                  t(`workspace.slashSource.${command.source}`)
                }}</span>
              </button>
              <p
                v-if="loadingCommands || !matchingSlashCommands.length"
                role="status"
                class="px-2 py-1 text-xs text-[var(--text-tertiary)]"
              >
                {{ t(loadingCommands ? 'common.loading' : 'workspace.slashNoMatches') }}
              </p>
              <p
                v-if="slashArgumentHint"
                data-testid="composer-slash-hint"
                class="px-2 pt-1 text-[11px] leading-snug text-[var(--text-tertiary)]"
              >
                {{ slashArgumentHint }}
              </p>
            </template>
          </div>
          <ComposerMentionMenu
            v-else-if="skillMenuOpen"
            :groups="mentionGroups"
            :style="skillMenuStyle"
            :query="skillMention?.query ?? ''"
            :active-index="activeSkillIndex"
            :loading="mentionsLoading || skills.skillsLoading"
            :failed="mentionSearchFailed"
            :no-project="!workspace.referenceCwd && mentionFilter !== 'skill'"
            :skill-scope="skillScopeLabel"
            @highlight="activeSkillIndex = $event"
            @select="selectMention"
          />
          <div
            v-else-if="referenceMenuOpen"
            id="composer-reference-listbox"
            data-testid="composer-reference-menu"
            role="listbox"
            :aria-label="t('workspace.mentionContext')"
            class="fixed z-[125] max-h-[320px] overflow-y-auto rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface-raised)]/95 p-1 shadow-[var(--shadow-popover)] backdrop-blur-xl"
            :style="skillMenuStyle"
            @mousedown.prevent
          >
            <template v-for="group in referenceGroups" :key="group.title">
              <p
                class="px-2.5 pb-0.5 pt-1.5 text-[10px] font-medium uppercase tracking-wide text-[var(--text-tertiary)]"
              >
                {{ group.title }}
              </p>
              <div
                v-for="entry in group.options"
                :id="`composer-reference-${entry.index}`"
                :key="`${entry.option.kind}:${entry.option.id}`"
                role="option"
                tabindex="-1"
                :aria-selected="entry.index === referenceIndex"
                class="flex h-9 w-full cursor-pointer items-center gap-2 rounded-[var(--radius-xs)] px-2 text-left outline-none"
                :class="
                  entry.index === referenceIndex
                    ? 'bg-[var(--accent-tint)] text-[var(--accent)]'
                    : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                "
                :title="entry.option.detail"
                @mouseenter="referenceIndex = entry.index"
                @mousedown.prevent="selectReference(entry.option)"
              >
                <Folder
                  v-if="entry.option.kind === 'directory'"
                  aria-hidden="true"
                  class="size-3.5 shrink-0"
                />
                <FileText v-else aria-hidden="true" class="size-3.5 shrink-0" />
                <span class="max-w-[52%] shrink-0 truncate text-[11.5px] font-medium">
                  {{ entry.option.label }}
                </span>
                <span class="min-w-0 flex-1 truncate text-[10.5px] text-[var(--text-secondary)]">
                  {{ entry.option.detail }}
                </span>
                <button
                  v-if="entry.option.kind === 'directory'"
                  type="button"
                  tabindex="-1"
                  data-testid="composer-reference-open"
                  class="inline-flex size-5 shrink-0 items-center justify-center rounded-[var(--radius-xs)] opacity-70 hover:bg-[var(--bg-hover)] hover:text-[var(--accent)] hover:opacity-100 focus-visible:text-[var(--accent)] focus-visible:opacity-100"
                  :aria-label="$t('common.open')"
                  :title="$t('common.open')"
                  @mousedown.stop.prevent
                  @click.stop="enterReferenceLevel(entry.option)"
                >
                  <ChevronRight aria-hidden="true" class="size-3.5" />
                </button>
              </div>
            </template>
            <p
              v-if="referenceLoading && !referenceLevelOptions.length && !referenceMatches.length"
              role="status"
              class="px-2.5 py-2 text-[11.5px] text-[var(--text-tertiary)]"
            >
              {{ $t('common.loading') }}
            </p>
            <p
              v-else-if="!referenceOptions.length"
              role="status"
              class="px-2.5 py-2 text-[11.5px] text-[var(--text-tertiary)]"
            >
              {{ $t('workspace.referenceNoMatches') }}
            </p>
          </div>
          <div
            v-else-if="chatMenuOpen"
            id="composer-chat-reference-listbox"
            data-testid="composer-chat-reference-menu"
            role="listbox"
            :aria-label="t('workspace.mentionChatContext')"
            class="fixed z-[125] max-h-[320px] overflow-y-auto rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface-raised)]/95 p-1 shadow-[var(--shadow-popover)] backdrop-blur-xl"
            :style="skillMenuStyle"
            @mousedown.prevent
          >
            <p
              class="px-2.5 pb-0.5 pt-1.5 text-[10px] font-medium uppercase tracking-wide text-[var(--text-tertiary)]"
            >
              {{ $t('workspace.referenceChats') }}
            </p>
            <div
              v-for="(option, index) in chatReferenceChoices"
              :id="`composer-chat-reference-${index}`"
              :key="option.id"
              role="option"
              tabindex="-1"
              :aria-selected="index === chatReferenceIndex"
              class="flex h-9 w-full cursor-pointer items-center gap-2 rounded-[var(--radius-xs)] px-2 text-left outline-none"
              :class="
                index === chatReferenceIndex
                  ? 'bg-[var(--accent-tint)] text-[var(--accent)]'
                  : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              "
              :title="option.path"
              @mouseenter="chatReferenceIndex = index"
              @mousedown.prevent="selectChatReference(option)"
            >
              <MessageSquare aria-hidden="true" class="size-3.5 shrink-0" />
              <span class="max-w-[52%] shrink-0 truncate text-[11.5px] font-medium">
                {{ option.label }}
              </span>
              <span class="min-w-0 flex-1 truncate text-[10.5px] text-[var(--text-secondary)]">
                {{ option.detail }}
              </span>
            </div>
            <p
              v-if="!chatReferenceChoices.length"
              role="status"
              class="px-2.5 py-2 text-[11.5px] text-[var(--text-tertiary)]"
            >
              {{ $t('workspace.referenceNoChats') }}
            </p>
          </div>
        </Teleport>
        <div class="command-console-controls flex min-w-0 flex-nowrap items-center gap-2">
          <div class="composer-tools flex min-w-0 items-center gap-0.5">
            <DropdownMenuRoot v-model:open="addMenuOpen" :modal="false">
              <DropdownMenuTrigger as-child>
                <button
                  type="button"
                  data-testid="composer-add"
                  class="cockpit-control-button inline-flex h-8 min-w-8 shrink-0 items-center justify-center gap-1 rounded-[var(--radius-sm)] px-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] data-[state=open]:bg-[var(--bg-hover)]"
                  :aria-label="$t('workspace.composerAdd')"
                  :title="$t('workspace.composerAdd')"
                >
                  <Plus aria-hidden="true" class="size-4 shrink-0" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuPortal>
                <DropdownMenuContent
                  side="top"
                  align="start"
                  :side-offset="8"
                  :collision-padding="8"
                  class="z-[125] w-[min(15rem,calc(100vw-16px))] rounded-[var(--menu-radius)] border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-1.5 shadow-[var(--shadow-popover)]"
                  @close-auto-focus="restoreAddMenuFocus"
                >
                  <DropdownMenuItem
                    data-testid="composer-add-image"
                    class="composer-add-item"
                    :disabled="inputLocked || !supportsImages"
                    :title="!supportsImages ? $t('workspace.imageUnsupported') : undefined"
                    @select="chooseImages"
                  >
                    <ImagePlus aria-hidden="true" class="size-4 shrink-0" />
                    {{ $t('workspace.attachImage') }}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    data-testid="composer-add-project-file"
                    class="composer-add-item"
                    :disabled="
                      !workspace.referenceCwd || Boolean(selectedImageModel || inputLocked)
                    "
                    @select="openSkillMention('file')"
                  >
                    <FileIcon aria-hidden="true" class="size-4 shrink-0" />
                    {{ $t('workspace.mentionFile') }}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    data-testid="composer-add-project-directory"
                    class="composer-add-item"
                    :disabled="
                      !workspace.referenceCwd || Boolean(selectedImageModel || inputLocked)
                    "
                    @select="openSkillMention('directory')"
                  >
                    <Folder aria-hidden="true" class="size-4 shrink-0" />
                    {{ $t('workspace.mentionDirectory') }}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    data-testid="composer-skill-trigger"
                    class="composer-add-item"
                    :disabled="Boolean(selectedImageModel || inputLocked)"
                    @select="openSkillMention('skill')"
                  >
                    <AtSign aria-hidden="true" class="size-4 shrink-0" />
                    {{ $t('workspace.mentionSkill') }}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    data-testid="composer-reference-trigger"
                    class="composer-add-item"
                    :disabled="Boolean(selectedImageModel || inputLocked)"
                    @select="openReferenceMention"
                  >
                    <AtSign aria-hidden="true" class="size-4 shrink-0" />
                    {{ $t('workspace.mentionContext') }}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    data-testid="composer-chat-reference-trigger"
                    class="composer-add-item"
                    :disabled="Boolean(selectedImageModel || inputLocked)"
                    @select="openChatReferenceMention"
                  >
                    <MessageSquare aria-hidden="true" class="size-4 shrink-0" />
                    {{ $t('workspace.mentionChatContext') }}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    data-testid="composer-slash-trigger"
                    class="composer-add-item"
                    :disabled="Boolean(selectedImageModel || inputLocked)"
                    @select="openSlashCommandMention"
                  >
                    <Sparkles aria-hidden="true" class="size-4 shrink-0" />
                    {{ $t('workspace.invokeSkill') }}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    data-testid="composer-compact"
                    class="composer-add-item"
                    :disabled="compactDisabled"
                    :aria-busy="manualCompacting"
                    :title="
                      !sessions.currentId
                        ? $t('workspace.compactSessionMissing')
                        : manualCompacting
                          ? $t('workspace.compactingNow')
                          : undefined
                    "
                    @select="compactContext"
                  >
                    <LoaderCircle
                      v-if="manualCompacting"
                      aria-hidden="true"
                      class="size-4 shrink-0 motion-safe:animate-spin"
                    />
                    <Minimize2 v-else aria-hidden="true" class="size-4 shrink-0" />
                    {{ $t('workspace.compactContext') }}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator class="my-1 border-t border-[var(--border-subtle)]" />
                  <DropdownMenuCheckboxItem
                    v-for="mode in ADD_MENU_MODES"
                    :key="mode"
                    :data-testid="`composer-mode-${mode}`"
                    class="composer-add-item"
                    :model-value="agentMode === mode"
                    :disabled="busy || inputLocked"
                    :title="t(`${AGENT_MODE_LABEL_KEYS[mode]}Description`)"
                    @select="switchComposerMode(mode)"
                  >
                    <component
                      :is="mode === 'plan' ? ListChecks : Target"
                      aria-hidden="true"
                      class="size-4 shrink-0"
                    />
                    <span>{{ t(AGENT_MODE_LABEL_KEYS[mode]) }}</span>
                    <Check
                      v-if="agentMode === mode"
                      aria-hidden="true"
                      class="ml-auto size-4 shrink-0"
                    />
                  </DropdownMenuCheckboxItem>
                </DropdownMenuContent>
              </DropdownMenuPortal>
            </DropdownMenuRoot>
            <button
              v-if="agentMode !== 'agent'"
              type="button"
              class="cockpit-control-button inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-tint)] px-2 text-xs text-[var(--accent)] disabled:opacity-60"
              :disabled="busy || inputLocked"
              :aria-label="$t('workspace.modeAgent')"
              :title="$t('workspace.modeAgent')"
              @click="switchComposerMode(agentMode)"
            >
              <component
                :is="agentMode === 'plan' ? ListChecks : Target"
                aria-hidden="true"
                class="size-3.5"
              />
              <span class="composer-option-label">{{ t(AGENT_MODE_LABEL_KEYS[agentMode]) }}</span>
            </button>
            <ComposerOptionMenu
              ref="toolsMenu"
              v-model="toolPreset"
              v-model:open="toolsMenuOpen"
              :label="$t('workspace.changeTools')"
              :heading="$t('workspace.changeTools')"
              :icon="Wrench"
              :options="toolOptions"
              :disabled="busy || toolsApplying"
              :menu-width="390"
              @reselect="(value) => value === 'custom' && openCustomTools()"
              @interact="emit('unlockAudio')"
            />
            <ComposerOptionMenu
              v-model="permissionModeValue"
              :label="$t('workspace.permissionMode')"
              :heading="$t('workspace.permissionHeading')"
              :icon="ShieldCheck"
              :options="
                PERMISSION_MODES.map((mode) => ({
                  value: mode,
                  label: t(PERMISSION_MODE_LABEL_KEYS[mode]),
                  description: t(`${PERMISSION_MODE_LABEL_KEYS[mode]}Description`),
                  icon:
                    mode === 'ask' ? Hand : mode === 'accept-edits' ? SquareTerminal : ShieldAlert,
                  warning: mode === 'auto',
                  triggerLabel: mode === 'auto' ? t('workspace.permissionAutoShort') : undefined
                }))
              "
              :menu-width="390"
              @interact="emit('unlockAudio')"
            />
            <slot name="session-actions" />
          </div>
          <div
            class="console-tool-strip ml-auto flex flex-1 flex-nowrap items-center justify-end gap-1"
          >
            <ComposerModelPicker
              v-model:model="modelValue"
              v-model:thinking="thinkingValue"
              v-model:fast="fastValue"
              :options="modelOptions"
              :default-model="recommendedDefault"
              :thinking-levels="thinkingStops"
              :thinking-labels="thinkingLabels"
              :disabled="busy || sessionFolderMissing"
              :switching="modelSwitching"
              :refresh-group="$t('providerAccounts.freeModels')"
              :refresh-label="$t('providerAccounts.freeRefresh')"
              :refreshing="freeSnapshot.refreshing"
              @open="loadFreeSnapshot"
              @refresh="refreshFreeModels"
              @interact="emit('unlockAudio')"
            />
            <DropdownMenuRoot v-model:open="moreOpen" :modal="false">
              <DropdownMenuTrigger as-child>
                <button
                  type="button"
                  data-testid="composer-more"
                  class="cockpit-control-button inline-flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                  :aria-label="$t('nav.more')"
                  :title="$t('nav.more')"
                >
                  <MoreHorizontal aria-hidden="true" class="size-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuPortal>
                <DropdownMenuContent
                  side="top"
                  align="end"
                  :side-offset="10"
                  :collision-padding="8"
                  class="composer-more-menu z-[125] min-w-48 rounded-[var(--menu-radius)] border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-1.5 shadow-[var(--shadow-popover)]"
                >
                  <DropdownMenuItem as-child>
                    <button
                      type="button"
                      data-testid="composer-sound-toggle"
                      class="flex h-9 w-full items-center gap-2 rounded-[var(--radius-xs)] px-2 text-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                      :title="
                        soundEnabled ? $t('workspace.disableSound') : $t('workspace.enableSound')
                      "
                      :aria-label="
                        soundEnabled ? $t('workspace.disableSound') : $t('workspace.enableSound')
                      "
                      :aria-pressed="soundEnabled"
                      @click="onSoundToggle"
                    >
                      <Volume2 v-if="soundEnabled" aria-hidden="true" class="size-3.5" />
                      <VolumeX v-else aria-hidden="true" class="size-3.5 opacity-60" />
                      <span>{{
                        soundEnabled ? $t('workspace.disableSound') : $t('workspace.enableSound')
                      }}</span>
                    </button>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenuPortal>
            </DropdownMenuRoot>
            <WorkspaceVoiceControl />
            <Button
              v-if="busy"
              data-testid="composer-abort"
              class="composer-abort-button"
              variant="secondary"
              size="sm"
              :aria-label="$t('workspace.abort')"
              :title="$t('workspace.abort')"
              @click="emit('abort')"
            >
              <Square aria-hidden="true" class="size-3.5 fill-current" />
            </Button>
            <Button
              class="command-execute-button"
              variant="primary"
              size="sm"
              :aria-label="$t('workspace.send')"
              :title="$t('workspace.send')"
              :disabled="!canSend"
              :loading="Boolean(inputLocked)"
              @click="emitSend()"
            >
              <ArrowUp aria-hidden="true" class="size-[18px]" :stroke-width="2" />
            </Button>
          </div>
        </div>
      </div>
      <div
        class="command-console-hint mt-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 px-2 text-[10.5px] text-[var(--text-tertiary)]"
      >
        <p>
          {{
            $t(busy ? 'workspace.sendHintBusy' : 'workspace.sendHint', { modifier: queueModifier })
          }}
        </p>
        <slot name="token-usage" />
      </div>
      <div
        v-if="dragActive"
        class="pointer-events-none absolute inset-2 z-20 flex items-center justify-center rounded-[var(--radius-sm)] border border-dashed border-[var(--accent)] bg-[var(--bg-surface-raised)]/90 text-[12px] font-medium text-[var(--accent)]"
      >
        <ImagePlus aria-hidden="true" class="mr-2 size-4" />
        {{ $t('workspace.dropImages') }}
      </div>

      <AgentAuraFireBorder v-if="showComposerFire" :active="true" :target="inputBox" />
      <Dialog
        v-model:open="customToolsOpen"
        wide
        prominent-title
        compact-header
        close-on-escape
        body-class="flex min-h-0"
        :title="$t('workspace.sessionTools')"
        @open-auto-focus="focusCustomToolSearch"
        @close-auto-focus="restoreToolMenuFocus"
      >
        <ComposerToolList
          ref="customToolList"
          :tools="agent.tools"
          :saved="agent.customToolNames"
          :loading="agent.toolsLoading"
          :ready="agent.toolsKnown"
          :applying="toolsApplying"
          :busy="busy"
          :error="agent.toolsError"
          :refresh="refreshToolList"
          @apply="setCustomTools"
        />
      </Dialog>
      <Dialog
        :open="pendingFreeModel !== null"
        :title="$t('providerAccounts.freePrivacyTitle')"
        :description="$t('providerAccounts.freePrivacy')"
        close-on-escape
        @update:open="
          (open: boolean) => {
            if (!open) pendingFreeModel = null
          }
        "
      >
        <div class="flex justify-end gap-2 px-4 pb-4">
          <button
            type="button"
            class="rounded-[var(--radius-sm)] bg-[var(--accent)] px-3 py-1.5 text-[13px] text-white"
            data-testid="free-model-privacy-continue"
            @click="acceptFreePrivacy"
          >
            {{ $t('providerAccounts.freePrivacyContinue') }}
          </button>
        </div>
      </Dialog>
      <Dialog v-model:open="previewOpen" wide :title="$t('workspace.previewImage')">
        <img
          v-if="previewImage"
          :src="previewSource(previewImage)"
          :alt="previewImage.name"
          class="max-h-[68vh] w-full object-contain"
        />
      </Dialog>
    </div>
  </div>
</template>

<style scoped>
/*
 * Composer content shares the transcript's centered band width so the input
 * lines up with the message column above it.
 */
.composer-band {
  width: min(100%, var(--chat-composer-max-width, var(--chat-content-max-width, 760px)));
  margin-inline: auto;
  /* Enable container queries so the control row can degrade to icon-only
   * buttons based on the composer band's own width, not the window's. */
  container-type: inline-size;
}

.composer-queue {
  width: min(100%, var(--chat-composer-max-width, var(--chat-content-max-width, 760px)));
  margin-inline: auto;
}

/* Keeps a full page's height (two 28px rows, their gap and bottom padding) on a shorter last page. */
.composer-queue-list--paged {
  min-height: calc(2 * 1.75rem + 1px + 0.375rem);
}

.command-console--ultra {
  border-top-color: transparent;
}

.command-console-input--ultra {
  border-color: transparent;
  background: transparent;
  box-shadow: none;
  clip-path: none;
}

/* Keep the placeholder out of the editable line so Chromium can paint the
 * native caret at the start of an empty draft. */
.composer-editor {
  position: relative;
  -webkit-user-select: text;
  user-select: text;
  display: block;
  min-height: 44px;
  width: 100%;
  caret-color: var(--text-primary);
}

.composer-editor:empty {
  min-width: 1px;
}

.composer-editor[data-empty='true']::before {
  position: absolute;
  top: 0;
  left: 0;
  white-space: nowrap;
  color: var(--control-placeholder);
  width: max-content;
  max-width: calc(100cqw - 2 * var(--composer-padding));
  overflow: hidden;
  text-overflow: ellipsis;
  content: attr(data-placeholder);
  pointer-events: none;
}

.composer-editor:focus,
.composer-editor:focus-visible {
  border-radius: 0;
  box-shadow: none;
  outline: none;
}

/* The editable region grows naturally, then scrolls without moving the actions. */
.composer-text-area {
  -webkit-user-select: text;
  user-select: text;
  overscroll-behavior: contain;
  min-height: 76px;
  max-height: min(240px, 32vh);
  overflow-y: auto;
  overflow-wrap: anywhere;
  padding: var(--composer-padding) var(--composer-padding) 8px;
}

.command-console-input.composer-focused {
  border-color: var(--accent-border);
  box-shadow:
    var(--composer-shadow),
    0 0 0 1px var(--accent-border);
}

.command-console-controls {
  padding: 0 10px 10px;
}

.composer-add-item {
  display: flex;
  min-height: 34px;
  cursor: default;
  align-items: center;
  gap: 8px;
  border-radius: var(--radius-xs);
  padding: 5px 8px;
  color: var(--text-primary);
  font-size: 12px;
  outline: none;
}

.composer-add-item[data-highlighted] {
  background: var(--bg-hover);
}

.composer-add-item[data-state='checked'] {
  color: var(--accent);
}

.composer-add-item[data-disabled] {
  opacity: 0.45;
}

.composer-tools > *,
.console-tool-strip > :not([data-testid='workspace-model-select']) {
  flex-shrink: 0;
}

.console-tool-strip :deep([data-testid='workspace-model-select']) {
  min-width: 0;
  max-width: 280px;
  flex: 0 1 auto;
}

.console-tool-strip {
  min-width: 0;
  flex: 1 1 auto;
}

.console-tool-strip :deep(.ui-select-trigger) {
  height: 32px;
  border-color: transparent;
  background: transparent;
  box-shadow: none;
  color: var(--text-secondary);
  font-size: 12px;
}

.command-execute-button,
.composer-abort-button {
  width: var(--composer-action-size);
  height: var(--composer-action-size);
  padding: 0;
  border-radius: var(--radius-pill);
}

@container (max-width: 920px) {
  .command-console-controls :deep(.composer-option-label) {
    display: none;
  }
  .composer-tools :deep(.cockpit-control-button:not(.composer-context-usage)) {
    width: 32px;
    padding-inline: 0;
    justify-content: center;
  }
}

@container (max-width: 640px) {
  .command-console-controls {
    column-gap: 4px;
  }

  .composer-tools {
    gap: 0;
  }

  .composer-tools :deep(.cockpit-control-button),
  .console-tool-strip :deep(.cockpit-control-button) {
    width: 24px;
    min-width: 24px;
    padding-inline: 0;
    justify-content: center;
  }

  .composer-tools :deep(.composer-context-usage span) {
    display: none;
  }

  .console-tool-strip {
    min-width: 0;
    flex: 0 1 auto;
  }

  .console-tool-strip :deep(.composer-model-label),
  .console-tool-strip :deep(.composer-model-chevron) {
    display: none;
  }

  .console-tool-strip :deep([data-testid='workspace-model-select']) {
    min-width: 24px;
    max-width: 28px;
  }

  .console-tool-strip :deep(.ui-select-trigger) {
    column-gap: 0;
    padding-inline: 0;
    width: 24px;
  }
}
</style>

<style scoped>
@container (max-width: 324px) {
  .command-console-controls {
    flex-wrap: wrap;
    gap: 4px;
    padding-inline: 8px;
  }
  .command-execute-button,
  .composer-abort-button {
    width: 32px;
    height: 32px;
  }
}
</style>
