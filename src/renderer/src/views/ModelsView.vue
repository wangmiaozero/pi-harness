<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import {
  Plus,
  Pencil,
  Trash2,
  Check,
  Star,
  Eye,
  Wrench,
  Brain,
  Radio,
  Cpu,
  Circle,
  Zap,
  Video as VideoIcon,
  Image as ImageIcon,
  Sparkles,
  EyeOff,
  Layers
} from '@lucide/vue'
import { toast } from 'vue-sonner'
import type { ModelDefinition, ConnectionTestResult, ProviderProfile } from '@shared/ipc/api-types'
import type { ModelVisibilityUpdate } from '@shared/types/domain'
import type { ModelForm, ModelCapabilitiesPatch, ProviderForm } from '@shared/schemas/domain'
import { videoCustomJsonSchema } from '@shared/schemas/video'
import {
  DEFAULT_MEDIA_TIMEOUT_MS,
  MAX_MEDIA_TIMEOUT_MS,
  MIN_MEDIA_TIMEOUT_MS
} from '@shared/media/timeout'
import {
  DEFAULT_VIDEO_PROMPT_LIMIT,
  MAX_VIDEO_PROMPT_LIMIT,
  MIN_VIDEO_PROMPT_LIMIT
} from '@shared/video/prompt-limit'
import { toIpcModelMedia } from '@renderer/utils/model-media-patch'
import { PROTOCOLS } from '@shared/constants/protocols'
import { VIDEO_PROTOCOL_IDS, VIDEO_PARAMETER_NAMES } from '@shared/video/types'
import type {
  VideoModelMedia,
  VideoNumberConstraint,
  VideoParameterConstraints,
  VideoParameterDefaults,
  VideoParameterMode,
  VideoParameterName,
  VideoParameterOverrides,
  VideoParameterValue,
  VideoProtocolId,
  VideoStringConstraint
} from '@shared/video/types'
import {
  findProviderPreset,
  resolveModelDefaults,
  suggestedModelPresets
} from '@shared/constants/provider-presets'
import { PI_THINKING_LEVELS, type PiThinkingLevel } from '@shared/constants/index'
import PageHeader from '@renderer/components/common/PageHeader.vue'
import Button from '@renderer/components/ui/Button.vue'
import ProviderConnectionDetails from '@renderer/components/providers/ProviderConnectionDetails.vue'
import Input from '@renderer/components/ui/Input.vue'
import Select from '@renderer/components/ui/Select.vue'
import Combobox from '@renderer/components/ui/Combobox.vue'
import Dialog from '@renderer/components/ui/Dialog.vue'
import Badge from '@renderer/components/ui/Badge.vue'
import Switch from '@renderer/components/ui/Switch.vue'
import Checkbox from '@renderer/components/ui/Checkbox.vue'
import EmptyState from '@renderer/components/ui/EmptyState.vue'
import IconButton from '@renderer/components/ui/IconButton.vue'
import SearchField from '@renderer/components/ui/SearchField.vue'
import FilterMenu from '@renderer/components/ui/FilterMenu.vue'
import { useModelsStore } from '@renderer/stores/models'
import { useProvidersStore } from '@renderer/stores/providers'
import { formatRelativeTime } from '@renderer/utils/format'
import { chooseModelCreateProvider } from '@renderer/utils/model-provider-selection'
import {
  isChatImageModel,
  imageCapabilities,
  imageProviderApi,
  isImageGenerationModel,
  isImageStudioModel
} from '@shared/models/image-model'
import { isOpenAiVideosModel, isVideoStudioModel } from '@shared/models/video-model'
import { latestModelIds, pickNewestModel } from '@shared/providers/latest-models'

const props = withDefaults(
  defineProps<{ embedded?: boolean; scope?: string; createOnOpen?: boolean }>(),
  {
    embedded: false,
    scope: 'all',
    createOnOpen: false
  }
)
const emit = defineEmits<{ addProvider: [] }>()

const { t, locale } = useI18n()
const router = useRouter()
const modelsStore = useModelsStore()
const providersStore = useProvidersStore()

const dialogOpen = ref(false)
const deleteOpen = ref(false)
const testOpen = ref(false)
const editingId = ref<string | null>(null)
const deletingModel = ref<ModelDefinition | null>(null)
const testingModel = ref<ModelDefinition | null>(null)
const testResult = ref<ConnectionTestResult | null>(null)
const testLoading = ref(false)
const saving = ref(false)
const useProviderProtocol = ref(true)
const showAdvanced = ref(false)
/** Editable models.json provider key — may rename the provider on save. */
const providerKeyDraft = ref('')

const listGrid = {
  gridTemplateColumns:
    '28px 34px minmax(8rem, 1.2fr) minmax(6rem, 1fr) max-content max-content max-content max-content 24.5rem'
} as const
const actionGrid = {
  gridTemplateColumns: '2.75rem 3rem 6rem 3.5rem 3.5rem 3.5rem'
} as const

/** One capability the batch dialog can set; `undefined` means "leave as is". */
type BatchCapabilityKey = 'vision' | 'tools' | 'reasoning' | 'streaming' | 'image' | 'video'
const BATCH_CAPABILITIES: Array<{ key: BatchCapabilityKey; label: string }> = [
  { key: 'video', label: 'models.flagVideo' },
  { key: 'image', label: 'models.flagImage' },
  { key: 'vision', label: 'models.flagVision' },
  { key: 'tools', label: 'models.flagTools' },
  { key: 'reasoning', label: 'models.flagReasoning' },
  { key: 'streaming', label: 'models.flagStreaming' }
]

const defaultForm = (): ModelForm => ({
  providerId: '',
  modelId: '',
  displayName: '',
  protocol: 'openai-completions',
  enabled: true,
  reasoning: false,
  vision: false,
  tools: false,
  streaming: true,
  contextWindow: null,
  maxOutputTokens: null,
  thinkingLevels: undefined,
  media: {
    image: false,
    video: null,
    protocol: null,
    timeoutMs: null,
    maxPromptLength: null
  }
})

const form = ref<ModelForm>(defaultForm())
const videoProtocolOptions = VIDEO_PROTOCOL_IDS.map((id) => ({ value: id, label: id }))
const videoCapability = computed(() => form.value.media?.video ?? null)
const imageCapability = computed(() => form.value.media?.image === true)
const videoProtocol = ref('')
const videoCustomJson = ref('')
/** How an `openai-videos` create request carries the reference image. */
const videoOpenaiReference = ref<'' | 'multipart' | 'json'>('')
/** Paid media timeout, typed in seconds; empty keeps the shared default. */
const mediaTimeoutStr = ref('')
/** Video prompt ceiling, typed in characters; empty keeps the shared default. */
const promptLimitStr = ref('')

const mediaTimeoutSeconds = computed(() => ({
  min: Math.round(MIN_MEDIA_TIMEOUT_MS / 1000),
  max: Math.round(MAX_MEDIA_TIMEOUT_MS / 1000),
  fallback: Math.round(DEFAULT_MEDIA_TIMEOUT_MS / 1000)
}))

/** `null` = use the default; `undefined` = the field holds an unusable value. */
function parseMediaTimeoutMs(raw: string): number | null | undefined {
  const text = raw.trim()
  if (!text) return null
  const seconds = Number(text)
  if (!Number.isFinite(seconds)) return undefined
  const ms = Math.round(seconds * 1000)
  if (ms < MIN_MEDIA_TIMEOUT_MS || ms > MAX_MEDIA_TIMEOUT_MS) return undefined
  return ms
}

/** `null` = use the default; `undefined` = the field holds an unusable value. */
function parsePromptLimit(raw: string): number | null | undefined {
  const text = raw.trim()
  if (!text) return null
  const limit = Number(text)
  if (!Number.isFinite(limit) || !Number.isInteger(limit)) return undefined
  if (limit < MIN_VIDEO_PROMPT_LIMIT || limit > MAX_VIDEO_PROMPT_LIMIT) return undefined
  return limit
}

interface VideoParamDraft {
  /** Model-level default, as typed; empty means "no default". */
  fallback: string
  mode: VideoParameterMode
  /** Only read when `mode` is `override`. */
  override: string
}

function emptyVideoParams(): Record<VideoParameterName, VideoParamDraft> {
  return Object.fromEntries(
    VIDEO_PARAMETER_NAMES.map((name) => [name, { fallback: '', mode: 'inherit', override: '' }])
  ) as Record<VideoParameterName, VideoParamDraft>
}

const videoParams = ref<Record<VideoParameterName, VideoParamDraft>>(emptyVideoParams())

/**
 * Accepted values, typed as text: `30`, `4-15` or `4, 8, 12` for the duration,
 * comma separated values for aspect ratio and resolution. Empty means "this
 * model does not narrow the shared default".
 */
interface ConstraintDraft {
  duration: string
  aspectRatio: string
  resolution: string
}

function emptyConstraints(): ConstraintDraft {
  return { duration: '', aspectRatio: '', resolution: '' }
}

const videoConstraints = ref<ConstraintDraft>(emptyConstraints())

function parseValuesConstraint(raw: string): VideoStringConstraint | undefined {
  const values = raw
    .split(/[,，\s]+/)
    .map((value) => value.trim())
    .filter(Boolean)
  return values.length ? { values } : undefined
}

function parseDurationConstraint(raw: string): VideoNumberConstraint | undefined {
  const text = raw.trim()
  if (!text) return undefined
  const range = /^(\d{1,3})\s*[-~–]\s*(\d{1,3})$/.exec(text)
  if (range) {
    const min = Number(range[1])
    const max = Number(range[2])
    if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min)
      throw new Error('duration')
    return { min, max }
  }
  const values = text.split(/[,，\s]+/).filter(Boolean).map(Number)
  if (values.some((value) => !Number.isInteger(value) || value < 1))
    throw new Error('duration')
  return { values }
}

/** `null` clears the block; unusable text is reported by parameter name. */
function buildVideoConstraints(): VideoParameterConstraints | null {
  const duration = parseDurationConstraint(videoConstraints.value.duration)
  const aspectRatio = parseValuesConstraint(videoConstraints.value.aspectRatio)
  const resolution = parseValuesConstraint(videoConstraints.value.resolution)
  const constraints: VideoParameterConstraints = {
    ...(duration ? { duration } : {}),
    ...(aspectRatio ? { aspectRatio } : {}),
    ...(resolution ? { resolution } : {})
  }
  return Object.keys(constraints).length ? constraints : null
}

function loadVideoConstraints(constraints: VideoParameterConstraints | undefined): void {
  const duration = constraints?.duration
  videoConstraints.value = {
    duration: duration?.values?.length
      ? duration.values.join(', ')
      : duration?.min !== undefined && duration.max !== undefined
        ? `${duration.min}-${duration.max}`
        : '',
    aspectRatio: constraints?.aspectRatio?.values?.join(', ') ?? '',
    resolution: constraints?.resolution?.values?.join(', ') ?? ''
  }
}

/**
 * The form keeps every value as text; only `duration`/`seed` are numbers and
 * only `generateAudio` is a boolean. An unparsable value is reported by name
 * instead of being silently dropped into the request.
 */
function parseVideoParamValue(name: VideoParameterName, raw: string): VideoParameterValue | undefined {
  const text = raw.trim()
  if (!text) return undefined
  if (name === 'generateAudio') {
    if (text === 'true') return true
    if (text === 'false') return false
    throw new Error(name)
  }
  if (name === 'duration' || name === 'seed') {
    const parsed = Number(text)
    if (!Number.isInteger(parsed)) throw new Error(name)
    return parsed
  }
  return text
}

function buildVideoParameters(): {
  generationDefaults: VideoParameterDefaults | null
  overrides: VideoParameterOverrides | null
} {
  const generationDefaults: VideoParameterDefaults = {}
  const overrides: VideoParameterOverrides = {}
  for (const name of VIDEO_PARAMETER_NAMES) {
    const draft = videoParams.value[name]
    const fallback = parseVideoParamValue(name, draft.fallback)
    if (fallback !== undefined) generationDefaults[name] = fallback
    if (draft.mode === 'omit') {
      overrides[name] = { mode: 'omit' }
      continue
    }
    if (draft.mode === 'override') {
      const value = parseVideoParamValue(name, draft.override)
      if (value === undefined) throw new Error(name)
      overrides[name] = { mode: 'override', value }
    }
  }
  return {
    generationDefaults: Object.keys(generationDefaults).length ? generationDefaults : null,
    overrides: Object.keys(overrides).length ? overrides : null
  }
}

function loadVideoParameters(media: VideoModelMedia | undefined): void {
  videoParams.value = emptyVideoParams()
  for (const name of VIDEO_PARAMETER_NAMES) {
    const fallback = media?.generationDefaults?.[name]
    const override = media?.overrides?.[name]
    videoParams.value[name] = {
      fallback: fallback === undefined ? '' : String(fallback),
      mode: override?.mode ?? 'inherit',
      override: override?.value === undefined ? '' : String(override.value)
    }
  }
}

const videoParamModeOptions = computed(() =>
  (['inherit', 'override', 'omit'] as const).map((mode) => ({
    value: mode,
    label: t(`models.videoParamMode_${mode}`)
  }))
)

const openaiReferenceOptions = computed(() =>
  (['multipart', 'json'] as const).map((form) => ({
    value: form,
    label: t(`models.openaiReference_${form}`)
  }))
)

/**
 * `/v1/videos` is Sora's own shape. A relay that serves Kling, Vidu or Seedance
 * on the same path may reject or drop the multipart reference image, so the
 * model form says so instead of leaving the mismatch to a paid failure.
 */
const openaiRelayWarning = computed(
  () =>
    !!videoCapability.value &&
    videoProtocol.value === 'openai-videos' &&
    !isOpenAiVideosModel(form.value.modelId.trim())
)

function patchMedia(patch: Partial<NonNullable<ModelForm['media']>>): void {
  form.value = { ...form.value, media: { ...(form.value.media ?? {}), ...patch } }
}

function toggleImageCapability(): void {
  patchMedia({ image: !imageCapability.value })
}

function toggleVideoCapability(): void {
  patchMedia({ video: videoCapability.value ? null : { t2v: true, i2v: false } })
}

function toggleVideoMode(mode: 't2v' | 'i2v'): void {
  const current = videoCapability.value
  if (!current) return
  patchMedia({ video: { ...current, [mode]: !current[mode] } })
}
const contextWindowStr = ref('')
const maxOutputStr = ref('')
const thinkingMap = ref<Record<PiThinkingLevel, string>>(
  Object.fromEntries(PI_THINKING_LEVELS.map((l) => [l, ''])) as Record<PiThinkingLevel, string>
)

const protocolOptions = computed(() => PROTOCOLS.map((p) => ({ value: p.id, label: p.label })))
const providerKeyOptions = computed(() =>
  providersStore.items.map((p) => ({
    value: p.key,
    label: p.key,
    hint: p.displayName && p.displayName !== p.key ? p.displayName : undefined
  }))
)

const isEditing = computed(() => editingId.value !== null)

const selectedProvider = computed(() =>
  providersStore.items.find((p) => p.id === form.value.providerId)
)
const selectedProviderPreset = computed(() =>
  findProviderPreset({
    key: providerKeyDraft.value,
    protocol: selectedProvider.value?.protocol ?? form.value.protocol,
    baseUrl: selectedProvider.value?.baseUrl
  })
)
const conflictingModelIds = computed(
  () =>
    new Set(
      modelsStore.items
        .filter(
          (model) => model.providerId === form.value.providerId && model.id !== editingId.value
        )
        .map((model) => model.modelId)
    )
)
const modelIdConflict = computed(() => conflictingModelIds.value.has(form.value.modelId.trim()))
const modelPresetOptions = computed(() =>
  suggestedModelPresets(selectedProviderPreset.value)
    .filter((model) => !conflictingModelIds.value.has(model.id))
    .map((model) => ({
      value: model.id,
      label: model.name,
      hint: model.contextWindow ? model.contextWindow.toLocaleString() : undefined
    }))
)

type ModelDefaults = {
  displayName: string
  vision: boolean
  reasoning: boolean
  tools: boolean
  streaming: boolean
  contextWindow: string
  maxOutputTokens: string
  thinking: Record<PiThinkingLevel, string>
}
let previousDefaults: ModelDefaults | undefined

function selectModelPreset(modelId: string) {
  if (isEditing.value) return
  const model = resolveModelDefaults(modelId, selectedProviderPreset.value)
  const blankThinking = Object.fromEntries(
    PI_THINKING_LEVELS.map((level) => [level, ''])
  ) as Record<PiThinkingLevel, string>
  const previous = previousDefaults ?? {
    ...defaultForm(),
    contextWindow: '',
    maxOutputTokens: '',
    thinking: blankThinking
  }
  const next: ModelDefaults = {
    displayName: model?.name ?? '',
    vision: model?.input?.includes('image') ?? false,
    reasoning: model?.reasoning ?? false,
    tools: model?.tools ?? false,
    streaming: model?.streaming ?? true,
    contextWindow: model?.contextWindow != null ? String(model.contextWindow) : '',
    maxOutputTokens: model?.maxOutputTokens != null ? String(model.maxOutputTokens) : '',
    thinking: Object.fromEntries(
      PI_THINKING_LEVELS.map((level) => [level, model?.thinkingLevels?.[level] ?? ''])
    ) as Record<PiThinkingLevel, string>
  }
  for (const key of ['displayName', 'vision', 'reasoning', 'tools', 'streaming'] as const) {
    if (form.value[key] === previous[key]) Object.assign(form.value, { [key]: next[key] })
  }
  if (!String(contextWindowStr.value).trim() || contextWindowStr.value === previous.contextWindow)
    contextWindowStr.value = next.contextWindow
  if (!String(maxOutputStr.value).trim() || maxOutputStr.value === previous.maxOutputTokens)
    maxOutputStr.value = next.maxOutputTokens
  if (JSON.stringify(thinkingMap.value) === JSON.stringify(previous.thinking)) {
    thinkingMap.value = next.thinking
    form.value.thinkingLevels = model?.thinkingLevels ? { ...model.thinkingLevels } : undefined
  }
  previousDefaults = next
}

watch([() => form.value.modelId, selectedProviderPreset], () => {
  if (dialogOpen.value && !isEditing.value) selectModelPreset(form.value.modelId)
})

function bindProvider(p: ProviderProfile | undefined) {
  if (!p) return
  form.value.providerId = p.id
  providerKeyDraft.value = p.key
  if (useProviderProtocol.value) form.value.protocol = p.protocol
}

function providerToForm(p: ProviderProfile, key: string): ProviderForm {
  return {
    key,
    name: p.name || p.displayName || key,
    displayName: p.displayName,
    enabled: p.enabled,
    protocol: p.protocol,
    baseUrl: p.baseUrl,
    // Shallow snapshot: the provider profile is reactive and its nested
    // `apiKey` object is a proxy that IPC cannot structured-clone.
    apiKey: p.apiKey ? { ...p.apiKey } : null,
    headers: { ...p.headers },
    authHeader: p.authHeader,
    timeout: p.timeout,
    defaultModelId: p.defaultModelId
  }
}

watch(
  () => form.value.providerId,
  (id) => {
    const p = providersStore.items.find((x) => x.id === id)
    if (p && p.key !== providerKeyDraft.value.trim()) providerKeyDraft.value = p.key
    if (p && useProviderProtocol.value) form.value.protocol = p.protocol
  }
)

watch(providerKeyDraft, (v) => {
  const match = providersStore.items.find((p) => p.key === v.trim())
  if (match && match.id !== form.value.providerId) form.value.providerId = match.id
})

const imageLabels = computed(() => {
  const providers = new Map(providersStore.items.map((provider) => [provider.id, provider]))
  return new Map(modelsStore.items.map((model) => {
    const provider = providers.get(model.providerId)
    const api = imageProviderApi(provider?.baseUrl ?? '', model.protocol)
    const caps = imageCapabilities(model.modelId, api, model.capabilities.image)
    const labels = [
      model.vision ? t('imageOptions.vision') : '',
      caps.route !== 'custom' || model.showInImages ? t(`imageOptions.${caps.route}`) : '',
      caps.edit === 'supported' ? t('imageOptions.edit') : ''
    ]
    return [model.id, labels.filter(Boolean).join(' · ')]
  }))
})

function providerKeyFor(model: ModelDefinition): string | undefined {
  return providersStore.items.find((p) => p.id === model.providerId)?.key
}

const providerFilter = ref(props.scope)
const filterProviders = computed(() =>
  providersStore.items.filter((provider) =>
    modelsStore.items.some((model) => model.providerId === provider.id)
  )
)
const query = ref('')

/** Capability keys the column filter can narrow the table down to. */
const capabilityFilter = ref<string[]>([])
const capabilityFilterOptions = computed(() =>
  BATCH_CAPABILITIES.map(({ key, label }) => ({ value: key, label: t(label) }))
)

/** Mirrors the icons the capability column renders for each model. */
function hasCapability(model: ModelDefinition, key: string): boolean {
  switch (key) {
    case 'image':
      return isImageGenerationModel(model)
    case 'video':
      return isVideoStudioModel(model)
    case 'vision':
      return model.vision
    case 'tools':
      return model.tools
    case 'reasoning':
      return model.reasoning
    case 'streaming':
      return model.streaming
    default:
      return false
  }
}

const filteredModels = computed(() => {
  const q = query.value.trim().toLowerCase()
  return modelsStore.items.filter((m) => {
    if (providerFilter.value !== 'all' && m.providerId !== providerFilter.value) return false
    // Each selected capability is required, so the filter narrows while it stacks.
    if (!capabilityFilter.value.every((key) => hasCapability(m, key))) return false
    if (!q) return true
    const pk = providerKeyFor(m)?.toLowerCase() ?? ''
    return (
      m.displayName.toLowerCase().includes(q) ||
      m.modelId.toLowerCase().includes(q) ||
      pk.includes(q) ||
      m.protocol.toLowerCase().includes(q)
    )
  })
})

const activeModel = computed(
  () => modelsStore.items.find((m) => modelsStore.isActive(m, providerKeyFor(m))) ?? null
)

const savingVisibility = ref(false)
async function saveVisibility(entries: ModelVisibilityUpdate[]) {
  savingVisibility.value = true
  try {
    await modelsStore.setVisibility(entries)
  } finally {
    savingVisibility.value = false
  }
}

async function setVisible(entry: ModelVisibilityUpdate) {
  try {
    await saveVisibility([entry])
  } catch (e) {
    toast.error((e as { message?: string }).message ?? t('common.failed'))
  }
}

async function showOnlyNewestModel() {
  const owned =
    providerFilter.value === 'all'
      ? modelsStore.items
      : modelsStore.items.filter((model) => model.providerId === providerFilter.value)
  const keep = pickNewestModel(owned)
  if (!keep) {
    toast.info(t('models.newestUnavailable'))
    return
  }
  const entries = owned
    .filter((model) => model.enabled !== (model.id === keep.id))
    .map((model) => ({ id: model.id, enabled: model.id === keep.id }))
  try {
    if (entries.length) await saveVisibility(entries)
    toast.success(t('models.newestKept', { name: keep.displayName || keep.modelId }))
  } catch (e) {
    toast.error((e as { message?: string }).message ?? t('common.failed'))
  }
}

async function showLatestModels() {
  const scoped = providersStore.items.filter(
    (provider) => providerFilter.value === 'all' || provider.id === providerFilter.value
  )
  const entries: { id: string; enabled: boolean }[] = []
  let shown = 0
  for (const provider of scoped) {
    const latest = latestModelIds(provider)
    const owned = modelsStore.items.filter((model) => model.providerId === provider.id)
    if (!latest || !owned.some((model) => latest.has(model.modelId.toLowerCase()))) continue
    for (const model of owned) {
      const enabled =
        latest.has(model.modelId.toLowerCase()) || modelsStore.isActive(model, provider.key)
      if (enabled) shown++
      if (model.enabled !== enabled) entries.push({ id: model.id, enabled })
    }
  }
  if (!shown) {
    toast.info(t('models.latestUnavailable'))
    return
  }
  try {
    await saveVisibility(entries)
    toast.success(t('models.latestShown', { count: shown }))
  } catch (e) {
    toast.error((e as { message?: string }).message ?? t('common.failed'))
  }
}

function protocolLabel(protocol: string): string {
  return PROTOCOLS.find((p) => p.id === protocol)?.label ?? protocol
}

// ---- Batch capability editing -------------------------------------------
const batchOpen = ref(false)
const batchSaving = ref(false)
const selectedIds = ref<string[]>([])
/** `null` keeps the current value; the dialog starts with nothing changed. */
const batchDraft = ref<Record<BatchCapabilityKey, boolean | null>>({
  vision: null,
  tools: null,
  reasoning: null,
  streaming: null,
  image: null,
  video: null
})
/** Video routing is applied to every selected model; empty string keeps it. */
const batchVideoProtocol = ref<VideoProtocolId | ''>('')
/** `null` keeps each model's i2v flag; when set it overrides the whole video patch. */
const batchVideoI2v = ref<boolean | null>(null)
/** Paid media timeout typed in seconds; empty keeps each model's own value. */
const batchTimeoutStr = ref('')
const batchProtocolOptions = computed(() => [
  { value: '', label: t('models.batchKeep') },
  ...VIDEO_PROTOCOL_IDS.map((id) => ({ value: id, label: id }))
])

const selectedSet = computed(() => new Set(selectedIds.value))
const allVisibleSelected = computed(
  () =>
    filteredModels.value.length > 0 &&
    filteredModels.value.every((model) => selectedSet.value.has(model.id))
)

function isSelected(model: ModelDefinition): boolean {
  return selectedSet.value.has(model.id)
}

function toggleSelected(model: ModelDefinition): void {
  selectedIds.value = isSelected(model)
    ? selectedIds.value.filter((id) => id !== model.id)
    : [...selectedIds.value, model.id]
}

function toggleSelectAll(): void {
  selectedIds.value = allVisibleSelected.value ? [] : filteredModels.value.map((m) => m.id)
}

function openBatchCapabilities(): void {
  if (!selectedIds.value.length) {
    toast.info(t('models.batchCapabilitiesEmpty'))
    return
  }
  batchDraft.value = {
    vision: null,
    tools: null,
    reasoning: null,
    streaming: null,
    image: null,
    video: null
  }
  batchVideoProtocol.value = ''
  batchVideoI2v.value = null
  batchTimeoutStr.value = ''
  batchOpen.value = true
}

/** Cycles a capability: keep → on → off → keep, so "leave alone" stays reachable. */
function cycleBatchCapability(key: BatchCapabilityKey): void {
  const current = batchDraft.value[key]
  batchDraft.value = {
    ...batchDraft.value,
    [key]: current === null ? true : current ? false : null
  }
}

/** Routing only makes sense on models the batch marks as video-capable. */
const batchVideoRoutingVisible = computed(() => batchDraft.value.video === true)
/** The timeout belongs to whichever media capability the batch turns on. */
const batchTimeoutVisible = computed(
  () => batchDraft.value.image === true || batchDraft.value.video === true
)

/** Cycles i2v: keep → on → off → keep, so "leave alone" stays reachable. */
function cycleBatchVideoI2v(): void {
  batchVideoI2v.value =
    batchVideoI2v.value === null ? true : batchVideoI2v.value ? false : null
}

const batchChangedCount = computed(
  () =>
    Object.values(batchDraft.value).filter((value) => value !== null).length +
    (batchVideoRoutingVisible.value && batchVideoProtocol.value ? 1 : 0) +
    (batchVideoRoutingVisible.value && batchVideoI2v.value !== null ? 1 : 0) +
    (batchTimeoutVisible.value && batchTimeoutStr.value.trim() ? 1 : 0)
)

async function applyBatchCapabilities(): Promise<void> {
  if (!batchChangedCount.value || batchSaving.value) return
  const mediaTimeout = parseMediaTimeoutMs(batchTimeoutStr.value)
  if (mediaTimeout === undefined) {
    toast.error(t('models.mediaTimeoutInvalid', mediaTimeoutSeconds.value))
    return
  }
  const patch: ModelCapabilitiesPatch = {}
  for (const { key } of BATCH_CAPABILITIES) {
    const value = batchDraft.value[key]
    if (value === null) continue
    if (key === 'video') {
      patch.video = value
        ? { t2v: true, ...(batchVideoI2v.value === null ? {} : { i2v: batchVideoI2v.value }) }
        : null
    } else patch[key] = value
  }
  if (batchVideoRoutingVisible.value) {
    if (batchVideoProtocol.value) patch.videoProtocol = batchVideoProtocol.value
  }
  if (batchTimeoutVisible.value && mediaTimeout !== null) patch.timeoutMs = mediaTimeout
  batchSaving.value = true
  try {
    const ids = [...selectedIds.value]
    await modelsStore.setCapabilities(ids, patch)
    toast.success(t('models.batchCapabilitiesDone', { count: ids.length }))
    batchOpen.value = false
  } catch (e) {
    toast.error((e as { message?: string }).message ?? t('common.failed'))
  } finally {
    batchSaving.value = false
  }
}

function resetThinkingMap(src?: ModelDefinition['thinkingLevels']) {
  thinkingMap.value = Object.fromEntries(
    PI_THINKING_LEVELS.map((l) => [l, src?.[l] ?? ''])
  ) as Record<PiThinkingLevel, string>
}

function buildThinkingLevels(): ModelForm['thinkingLevels'] {
  const entries: [PiThinkingLevel, string | null][] = []
  for (const level of PI_THINKING_LEVELS) {
    const value = thinkingMap.value[level]?.trim()
    if (value) entries.push([level, value])
    else if (form.value.thinkingLevels?.[level] === null) entries.push([level, null])
  }
  if (entries.length === 0) return undefined
  return Object.fromEntries(entries) as NonNullable<ModelForm['thinkingLevels']>
}

function openCreate() {
  previousDefaults = undefined
  editingId.value = null
  form.value = defaultForm()
  videoProtocol.value = ''
  videoCustomJson.value = ''
  videoOpenaiReference.value = ''
  mediaTimeoutStr.value = ''
  promptLimitStr.value = ''
  videoParams.value = emptyVideoParams()
  videoConstraints.value = emptyConstraints()
  contextWindowStr.value = ''
  maxOutputStr.value = ''
  useProviderProtocol.value = true
  showAdvanced.value = false
  resetThinkingMap()
  bindProvider(chooseModelCreateProvider(providersStore.items, providerFilter.value))
  dialogOpen.value = true
}

function openEdit(model: ModelDefinition) {
  editingId.value = model.id
  const provider = providersStore.items.find((p) => p.id === model.providerId)
  useProviderProtocol.value = !provider || provider.protocol === model.protocol
  form.value = {
    providerId: model.providerId,
    modelId: model.modelId,
    displayName: model.displayName,
    protocol: model.protocol,
    enabled: model.enabled,
    reasoning: model.reasoning,
    vision: model.vision,
    tools: model.tools,
    streaming: model.streaming,
    contextWindow: model.contextWindow,
    maxOutputTokens: model.maxOutputTokens,
    thinkingLevels: model.thinkingLevels as ModelForm['thinkingLevels'],
    media: {
      image: model.capabilities.image === true,
      video: model.video
        ? { t2v: model.video.t2v === true, i2v: model.video.i2v === true }
        : model.capabilities.video
          ? { t2v: model.capabilities.video.t2v, i2v: model.capabilities.video.i2v }
          : null,
      protocol: model.video?.protocol ?? null,
      timeoutMs: model.video?.timeoutMs ?? null
    }
  }
  // models.json is the source of truth; the metadata mirror only covers models
  // saved by a build that kept video routing there.
  const media = model.video ?? (model.metadata.media as VideoModelMedia | undefined)
  // A protocol this build no longer ships is treated as "not set" so the select
  // starts empty instead of holding a value the save-time schema would reject.
  videoProtocol.value =
    media?.protocol && VIDEO_PROTOCOL_IDS.includes(media.protocol) ? media.protocol : ''
  videoCustomJson.value = media?.customJson ? JSON.stringify(media.customJson, null, 2) : ''
  videoOpenaiReference.value = media?.openaiReference ?? ''
  mediaTimeoutStr.value =
    typeof media?.timeoutMs === 'number' ? String(Math.round(media.timeoutMs / 1000)) : ''
  promptLimitStr.value =
    typeof media?.maxPromptLength === 'number' ? String(media.maxPromptLength) : ''
  loadVideoParameters(media)
  loadVideoConstraints(media?.constraints)
  contextWindowStr.value = model.contextWindow != null ? String(model.contextWindow) : ''
  maxOutputStr.value = model.maxOutputTokens != null ? String(model.maxOutputTokens) : ''
  providerKeyDraft.value = provider?.key ?? model.providerId
  resetThinkingMap(model.thinkingLevels)
  showAdvanced.value = Boolean(model.thinkingLevels && Object.keys(model.thinkingLevels).length)
  dialogOpen.value = true
}

function parseOptionalInt(value: string | number): number | null {
  const trimmed = String(value).trim()
  if (!trimmed) return null
  const n = parseInt(trimmed, 10)
  return Number.isFinite(n) && n > 0 ? n : null
}

async function resolveProviderIdForSave(): Promise<string | null> {
  const nextKey = providerKeyDraft.value.trim()
  if (!nextKey) {
    toast.error(t('providers.keyRequired'))
    return null
  }
  const exact = providersStore.items.find((p) => p.key === nextKey)
  if (exact) return exact.id

  const current = selectedProvider.value
  if (!current) {
    toast.error(t('models.providerMissing'))
    return null
  }
  const renamed = await providersStore.update(current.key, providerToForm(current, nextKey))
  if (!renamed) return null
  toast.success(t('providers.updated'))
  return renamed.key
}

async function save() {
  if (modelIdConflict.value) {
    toast.error(t('models.modelExists', { id: form.value.modelId.trim() }))
    return
  }
  saving.value = true
  try {
    const providerId = await resolveProviderIdForSave()
    if (!providerId) return
    form.value.providerId = providerId
    const provider = providersStore.items.find((p) => p.id === providerId)
    if (useProviderProtocol.value && provider) {
      form.value.protocol = provider.protocol
    }
    const media = form.value.media
    let customJson: VideoModelMedia['customJson'] | null
    if (media && videoProtocol.value === 'custom-json') {
      try {
        customJson = videoCustomJsonSchema.parse(JSON.parse(videoCustomJson.value))
      } catch {
        toast.error(t('models.videoCustomJsonInvalid'))
        return
      }
    } else {
      customJson = null
    }
    let videoParameters: ReturnType<typeof buildVideoParameters>
    try {
      videoParameters = buildVideoParameters()
    } catch (error) {
      toast.error(t('models.videoParamInvalid', { name: (error as Error).message }))
      return
    }
    let videoConstraintValues: VideoParameterConstraints | null
    try {
      videoConstraintValues = buildVideoConstraints()
    } catch (error) {
      toast.error(t('models.videoConstraintsInvalid', { name: (error as Error).message }))
      return
    }
    const mediaTimeout = parseMediaTimeoutMs(mediaTimeoutStr.value)
    if (mediaTimeout === undefined) {
      toast.error(t('models.mediaTimeoutInvalid', mediaTimeoutSeconds.value))
      return
    }
    const promptLimit = parsePromptLimit(promptLimitStr.value)
    if (promptLimit === undefined) {
      toast.error(
        t('models.promptLimitInvalid', {
          min: MIN_VIDEO_PROMPT_LIMIT,
          max: MAX_VIDEO_PROMPT_LIMIT
        })
      )
      return
    }
    const payload: ModelForm = {
      ...form.value,
      ...(media
        ? {
            // Electron IPC cannot structured-clone Vue reactive proxies, so the
            // media block is rebuilt as a plain snapshot.
            media: toIpcModelMedia(media, {
              protocol: (videoProtocol.value || null) as VideoProtocolId | null,
              customJson: customJson ?? null,
              generationDefaults: videoParameters.generationDefaults,
              overrides: videoParameters.overrides,
              timeoutMs: imageCapability.value || videoCapability.value ? mediaTimeout : null,
              maxPromptLength: videoCapability.value ? promptLimit : null,
              openaiReference:
                videoCapability.value && videoProtocol.value === 'openai-videos'
                  ? ((videoOpenaiReference.value || 'multipart') as
                      | 'multipart'
                      | 'json')
                  : null,
              constraints: videoCapability.value ? videoConstraintValues : null
            })
          }
        : {}),
      providerId,
      contextWindow: parseOptionalInt(contextWindowStr.value),
      maxOutputTokens: parseOptionalInt(maxOutputStr.value),
      thinkingLevels: buildThinkingLevels()
    }
    if (isEditing.value && editingId.value) {
      await modelsStore.update(editingId.value, payload)
      toast.success(t('models.updated'))
    } else {
      await modelsStore.create(payload)
      toast.success(t('models.created'))
    }
    dialogOpen.value = false
    await providersStore.fetchList()
  } catch (e) {
    toast.error((e as { message?: string }).message ?? t('common.failed'))
  } finally {
    saving.value = false
  }
}

function confirmDelete(model: ModelDefinition) {
  if (!canDeleteModel(model)) {
    toast.error(t('models.keepAtLeastOne'))
    return
  }
  deletingModel.value = model
  deleteOpen.value = true
}

/** Each provider must retain ≥1 model — hide delete when it's the last one. */
function canDeleteModel(model: ModelDefinition): boolean {
  return modelsStore.items.filter((m) => m.providerId === model.providerId).length > 1
}

async function doDelete() {
  if (!deletingModel.value) return
  if (!canDeleteModel(deletingModel.value)) {
    toast.error(t('models.keepAtLeastOne'))
    deleteOpen.value = false
    return
  }
  try {
    await modelsStore.remove(deletingModel.value.id)
    toast.success(t('models.deleted'))
    deleteOpen.value = false
    await providersStore.fetchList()
  } catch (e) {
    toast.error((e as { message?: string }).message ?? t('common.failed'))
  }
}

async function setActive(model: ModelDefinition) {
  const key = providerKeyFor(model)
  if (!key) {
    toast.error(t('models.providerMissing'))
    return
  }
  try {
    await modelsStore.setActive(key, model.modelId)
    toast.success(t('models.activated'))
  } catch (e) {
    toast.error((e as { message?: string }).message ?? t('common.failed'))
  }
}

function openImageModel(model: ModelDefinition) {
  void router.push({ name: 'images', query: { model: model.id } })
}

function openTest(model: ModelDefinition) {
  testingModel.value = model
  testResult.value = null
  testOpen.value = true
}

async function runTest() {
  const model = testingModel.value
  if (!model || testLoading.value) return
  const key = providerKeyFor(model)
  if (!key) {
    toast.error(t('models.providerMissing'))
    return
  }
  testLoading.value = true
  testResult.value = null
  try {
    const result = await providersStore.testConnection(key, model.modelId)
    testResult.value = result
    if (result.ok) toast.success(t('providers.testOk'))
    else toast.error(t(`providerDiagnostics.hints.${result.status}`))
  } catch (e) {
    toast.error((e as { message?: string }).message ?? t('common.failed'))
  } finally {
    testLoading.value = false
  }
}

onMounted(async () => {
  if (!props.embedded || (props.createOnOpen && !providersStore.items.length))
    await providersStore.fetchList()
  if (props.createOnOpen && providersStore.items.length) openCreate()
  await modelsStore.fetchList()
})
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <PageHeader v-if="!embedded">
      <div class="flex min-w-0 flex-col justify-center self-stretch">
        <h1
          class="text-[15px] font-semibold leading-[18px] tracking-tight text-[var(--text-primary)]"
        >
          {{ $t('models.title') }}
        </h1>
        <p class="mt-[3px] text-[11.5px] leading-[14px] text-[var(--text-tertiary)]">
          {{ $t('models.subtitle') }}
        </p>
      </div>
      <div class="flex items-center gap-2">
        <SearchField
          v-model="query"
          :placeholder="$t('models.filterPlaceholder')"
          class="w-[220px]"
        />
        <Button
          variant="primary"
          size="sm"
          :disabled="providersStore.items.length === 0"
          @click="openCreate"
        >
          <Plus class="size-3.5" />
          {{ $t('models.create') }}
        </Button>
      </div>
    </PageHeader>

    <div
      v-else
      class="flex min-h-[48px] shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--border-subtle)] px-5 py-1.5"
    >
      <div
        v-if="modelsStore.items.length > 0"
        class="flex min-w-[min(18rem,100%)] flex-1 items-center gap-2"
        data-testid="active-model-summary"
      >
        <span
          class="shrink-0 text-[10.5px] font-medium uppercase tracking-[0.06em] text-[var(--text-tertiary)]"
        >
          {{ $t('models.active') }}
        </span>
        <template v-if="activeModel">
          <span
            class="truncate font-[family-name:var(--font-mono)] text-[12.5px] text-[var(--text-primary)]"
            :title="`${providerKeyFor(activeModel)} / ${activeModel.modelId}`"
          >
            {{ providerKeyFor(activeModel) }}
            <span class="text-[var(--text-tertiary)]"> / </span>
            {{ activeModel.modelId }}
          </span>
          <span
            class="hidden truncate text-[11.5px] text-[var(--text-tertiary)] min-[1100px]:inline"
            :title="activeModel.displayName"
          >
            — {{ activeModel.displayName }}
          </span>
        </template>
        <span v-else class="truncate text-[12px] text-[var(--text-tertiary)]">
          {{ $t('models.noActiveHint') }}
        </span>
        <span class="ml-auto shrink-0 text-[11.5px] text-[var(--text-tertiary)]">
          <span class="font-medium tabular-nums text-[var(--text-primary)]">{{
            filteredModels.length
          }}</span>
          <span> / {{ modelsStore.items.length }} {{ $t('models.colModel') }}</span>
        </span>
      </div>
      <div class="ml-auto flex max-w-full items-center gap-2">
        <SearchField
          v-model="query"
          :placeholder="$t('models.filterPlaceholder')"
          class="w-[220px] min-w-0"
        />
        <Button
          size="sm"
          data-testid="models-batch-capabilities"
          :aria-label="$t('models.batchCapabilities')"
          :title="
            selectedIds.length
              ? $t('models.batchCapabilitiesHint')
              : $t('models.batchCapabilitiesEmpty')
          "
          :disabled="modelsStore.items.length === 0 || savingVisibility"
          @click="openBatchCapabilities"
        >
          <Layers class="size-3.5" :stroke-width="1.75" />
          <span class="hidden min-[1080px]:inline">{{ $t('models.batchCapabilities') }}</span>
          <span
            v-if="selectedIds.length"
            class="rounded-full bg-[var(--accent-tint-strong)] px-1 text-[10px] font-medium tabular-nums text-[var(--accent)]"
            data-testid="models-selected-count"
          >
            {{ selectedIds.length }}
          </span>
        </Button>
        <Button
          size="sm"
          data-testid="models-show-latest"
          :title="$t('models.showLatestHint')"
          :disabled="modelsStore.items.length === 0 || savingVisibility"
          @click="showLatestModels"
        >
          <Sparkles class="size-3.5" :stroke-width="1.75" />
          {{ $t('models.showLatest') }}
        </Button>
        <Button
          size="sm"
          data-testid="models-keep-newest"
          :title="$t('models.keepNewestHint')"
          :disabled="modelsStore.items.length === 0 || savingVisibility"
          @click="showOnlyNewestModel"
        >
          <EyeOff class="size-3.5" :stroke-width="1.75" />
          {{ $t('models.keepNewest') }}
        </Button>
        <Button
          variant="primary"
          size="sm"
          :disabled="providersStore.items.length === 0"
          @click="openCreate"
        >
          <Plus class="size-3.5" :stroke-width="1.75" />
          {{ $t('models.create') }}
        </Button>
      </div>
    </div>

    <div class="flex-1 overflow-y-auto px-5 pt-4 pb-6 space-y-4">
      <!-- Provider filter chips -->
      <div
        v-if="scope === 'all' && modelsStore.items.length > 0"
        class="flex flex-wrap items-center gap-1"
      >
        <button
          type="button"
          class="h-[26px] rounded-[8px] px-2 text-[11.5px] transition-colors"
          :class="
            providerFilter === 'all'
              ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
              : 'text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-secondary)]'
          "
          @click="providerFilter = 'all'"
        >
          {{ $t('models.filterAll') }}
        </button>
        <button
          v-for="p in filterProviders"
          :key="p.id"
          type="button"
          class="h-[26px] rounded-[8px] px-2 font-[family-name:var(--font-mono)] text-[11px] transition-colors"
          :class="
            providerFilter === p.id
              ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
              : 'text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-secondary)]'
          "
          @click="providerFilter = p.id"
        >
          {{ p.key }}
        </button>
      </div>

      <!-- A checked row brings its actions forward instead of hiding them in the header. -->
      <div
        v-if="modelsStore.items.length > 0 && selectedIds.length"
        data-testid="models-selection-bar"
        class="flex flex-wrap items-center gap-2 rounded-[var(--radius-md)] border border-[var(--accent-border)] bg-[var(--accent-tint)] px-3 py-1.5"
      >
        <span class="text-[12px] text-[var(--text-primary)]">
          {{ $t('models.batchSelection', { count: selectedIds.length }) }}
        </span>
        <Button
          size="sm"
          variant="primary"
          data-testid="models-selection-batch"
          @click="openBatchCapabilities"
        >
          <Layers class="size-3.5" :stroke-width="1.75" />
          {{ $t('models.batchCapabilities') }}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          data-testid="models-selection-clear"
          @click="selectedIds = []"
        >
          {{ $t('models.batchClear') }}
        </Button>
      </div>

      <div
        v-if="modelsStore.loading || providersStore.loading"
        class="py-12 text-center text-[11.5px] text-[var(--text-tertiary)]"
      >
        {{ $t('common.loading') }}
      </div>

      <EmptyState
        v-else-if="providersStore.items.length === 0"
        :title="$t('models.providerRequired')"
        :icon="Cpu"
      >
        <Button variant="primary" size="sm" class="mt-3" @click="emit('addProvider')">
          <Plus class="size-3.5" :stroke-width="1.75" />
          {{ $t('providers.create') }}
        </Button>
      </EmptyState>

      <EmptyState
        v-else-if="
          modelsStore.items.every((model) => scope !== 'all' && model.providerId !== scope)
        "
        :title="$t('models.empty')"
        :description="$t('models.emptyHint')"
        :icon="Cpu"
      >
        <Button
          variant="primary"
          size="sm"
          class="mt-3"
          :disabled="providersStore.items.length === 0"
          @click="openCreate"
        >
          {{ $t('models.createShort') }}
        </Button>
      </EmptyState>

      <EmptyState
        v-else-if="filteredModels.length === 0"
        :title="$t('models.filterEmpty')"
        :description="$t('models.filterEmptyHint')"
      />

      <!-- One parent grid + subgrid rows so every column shares the same tracks. -->
      <div
        v-else
        data-testid="models-table-scroll"
        class="overflow-x-auto overflow-y-hidden rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
      >
        <div class="grid min-w-[1210px] gap-x-2" :style="listGrid">
          <div
            class="col-span-full grid h-[30px] grid-cols-subgrid items-center border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-3 text-[10.5px] font-medium uppercase tracking-[0.06em] text-[var(--text-tertiary)]"
          >
            <span />
            <span class="flex items-center justify-center">
              <Checkbox
                data-testid="models-select-all"
                :model-value="allVisibleSelected"
                :label="$t('models.batchSelectAll')"
                @update:model-value="toggleSelectAll"
              />
            </span>
            <span class="min-w-0 truncate">{{ $t('models.colModel') }}</span>
            <span class="min-w-0 truncate">{{ $t('models.fieldModelId') }}</span>
            <span class="min-w-0 truncate">{{ $t('models.colProvider') }}</span>
            <span class="min-w-0 truncate">{{ $t('models.colProtocol') }}</span>
            <span class="flex min-w-0 items-center gap-1">
              <span class="min-w-0 truncate">{{ $t('models.colCapabilities') }}</span>
              <FilterMenu
                v-model="capabilityFilter"
                :label="$t('models.capabilityFilter')"
                :clear-label="$t('models.capabilityFilterClear')"
                :options="capabilityFilterOptions"
                test-id="models-capability-filter"
              />
            </span>
            <span class="min-w-0 truncate">{{ $t('models.colUpdated') }}</span>
            <span
              class="sticky right-0 z-20 grid self-stretch items-center border-l border-[var(--border-subtle)] table-sticky-cell pl-2 pr-3"
              :style="actionGrid"
            >
              <span class="truncate text-center" :title="$t('models.colVisibleHint')">
                {{ $t('models.colVisible') }}
              </span>
              <span class="flex justify-center" :title="$t('imageStudio.showModel')">
                <ImageIcon class="size-3.5" />
              </span>
              <span class="col-span-4 text-right">{{ $t('common.actions') }}</span>
            </span>
          </div>

          <div
            v-for="model in filteredModels"
            :key="model.id"
            class="group relative col-span-full grid grid-cols-subgrid items-center border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-3 transition-colors duration-[var(--motion-fast)] ease-[var(--ease-out)] last:border-b-0 hover:bg-[var(--bg-hover)] hover:[--row-tint:var(--bg-hover)]"
            :class="
              modelsStore.isActive(model, providerKeyFor(model))
                ? '!bg-[var(--bg-selected)] [--row-tint:var(--bg-selected)] hover:!bg-[var(--bg-hover)] hover:[--row-tint:var(--bg-hover)]'
                : ''
            "
            :style="{ height: 'var(--height-row)' }"
          >
            <span
              v-if="modelsStore.isActive(model, providerKeyFor(model))"
              class="pointer-events-none absolute left-0 top-1/2 h-6 w-[2px] -translate-y-1/2 rounded-r-full bg-[var(--accent)]"
            />

            <div class="flex size-3 shrink-0 items-center justify-center">
              <Check
                v-if="modelsStore.isActive(model, providerKeyFor(model))"
                class="size-3 text-[var(--accent)]"
                :stroke-width="2.5"
              />
              <Circle
                v-else
                class="size-1.5 fill-current text-[var(--text-disabled)]"
                :stroke-width="0"
              />
            </div>

            <div class="flex shrink-0 items-center justify-center">
              <Checkbox
                :data-testid="`model-select-${model.id}`"
                :model-value="isSelected(model)"
                :label="model.displayName"
                @update:model-value="toggleSelected(model)"
              />
            </div>

            <div class="min-w-0">
              <div class="flex min-w-0 items-center gap-1.5 overflow-hidden">
                <span
                  class="min-w-0 truncate whitespace-nowrap text-[13px] font-medium"
                  :class="
                    modelsStore.isActive(model, providerKeyFor(model))
                      ? 'text-[var(--accent)]'
                      : 'text-[var(--text-primary)]'
                  "
                  :title="
                    modelsStore.isActive(model, providerKeyFor(model))
                      ? `${model.displayName} · ${$t('models.active')}`
                      : model.displayName
                  "
                >
                  {{ model.displayName }}
                </span>
                <Badge v-if="!model.enabled" tone="muted" class="shrink-0">
                  {{ $t('common.disabled') }}
                </Badge>
                <Badge
                  v-if="isVideoStudioModel(model)"
                  data-testid="model-video-badge"
                  tone="success"
                  class="shrink-0"
                  :title="$t('models.videoModelHint')"
                >
                  {{ $t('models.videoModelBadge') }}
                </Badge>
              </div>
              <div
                v-if="imageLabels.get(model.id)"
                class="truncate text-[10px] leading-3 text-[var(--text-secondary)]"
                :title="imageLabels.get(model.id)"
              >
                {{ imageLabels.get(model.id) }}
              </div>
            </div>

            <div
              class="min-w-0 truncate whitespace-nowrap font-[family-name:var(--font-mono)] text-[11.5px] text-[var(--text-secondary)]"
              :title="model.modelId"
            >
              {{ model.modelId }}
            </div>

            <div
              class="min-w-0 truncate whitespace-nowrap font-[family-name:var(--font-mono)] text-[11.5px] text-[var(--text-tertiary)]"
              :title="providerKeyFor(model) ?? $t('common.unknown')"
            >
              {{ providerKeyFor(model) ?? $t('common.unknown') }}
            </div>

            <div
              class="min-w-0 truncate whitespace-nowrap text-[11.5px] text-[var(--text-secondary)]"
              :title="protocolLabel(model.protocol)"
            >
              {{ protocolLabel(model.protocol) }}
            </div>

            <div class="flex min-w-0 items-center gap-1 overflow-hidden">
              <span
                v-if="model.vision"
                class="inline-flex size-[18px] shrink-0 items-center justify-center rounded-[4px] bg-[var(--tone-vision-bg)] text-[var(--tone-vision-text)]"
                :title="$t('imageOptions.vision')"
              >
                <Eye class="size-3" :stroke-width="1.75" />
              </span>
              <span
                v-if="model.tools"
                class="inline-flex size-[18px] shrink-0 items-center justify-center rounded-[4px] bg-[var(--tone-tools-bg)] text-[var(--tone-tools-text)]"
                :title="$t('models.flagTools')"
              >
                <Wrench class="size-3" :stroke-width="1.75" />
              </span>
              <span
                v-if="model.reasoning"
                class="inline-flex size-[18px] shrink-0 items-center justify-center rounded-[4px] bg-[var(--tone-reasoning-bg)] text-[var(--tone-reasoning-text)]"
                :title="$t('models.flagReasoning')"
              >
                <Brain class="size-3" :stroke-width="1.75" />
              </span>
              <span
                v-if="isImageGenerationModel(model)"
                data-testid="model-flag-image"
                class="inline-flex size-[18px] shrink-0 items-center justify-center rounded-[4px] bg-[var(--tone-image-bg)] text-[var(--tone-image-text)]"
                :title="$t('models.flagImage')"
              >
                <ImageIcon class="size-3" :stroke-width="1.75" />
              </span>
              <span
                v-if="isVideoStudioModel(model)"
                data-testid="model-flag-video"
                class="inline-flex size-[18px] shrink-0 items-center justify-center rounded-[4px] bg-[var(--tone-video-bg)] text-[var(--tone-video-text)]"
                :title="$t('models.flagVideo')"
              >
                <VideoIcon class="size-3" :stroke-width="1.75" />
              </span>
              <span
                v-if="model.streaming"
                class="inline-flex size-[18px] shrink-0 items-center justify-center rounded-[4px] bg-[var(--tone-streaming-bg)] text-[var(--tone-streaming-text)]"
                :title="$t('models.flagStreaming')"
              >
                <Radio class="size-3" :stroke-width="1.75" />
              </span>
              <span
                v-if="
                  !model.vision &&
                  !model.tools &&
                  !model.reasoning &&
                  !model.streaming &&
                  !isImageGenerationModel(model) &&
                  !isVideoStudioModel(model)
                "
                class="text-[10.5px] text-[var(--text-disabled)]"
              >
                —
              </span>
            </div>

            <div
              class="whitespace-nowrap text-[10.5px] text-[var(--text-tertiary)]"
              :title="formatRelativeTime(model.updatedAt, locale)"
            >
              {{ formatRelativeTime(model.updatedAt, locale) }}
            </div>

            <div
              data-testid="model-action-cell"
              class="sticky right-0 z-10 grid h-full items-center border-l border-[var(--border-subtle)] table-sticky-cell pl-2 pr-3"
              :style="actionGrid"
            >
              <div class="flex items-center justify-center">
                <Switch
                  data-testid="model-visible-switch"
                  :model-value="model.enabled"
                  :disabled="savingVisibility"
                  :label="`${$t('models.colVisible')} · ${model.displayName}`"
                  @update:model-value="setVisible({ id: model.id, enabled: $event })"
                />
              </div>
              <div class="flex items-center justify-center" :title="$t('imageStudio.showModel')">
                <Switch
                  data-testid="model-images-switch"
                  :model-value="isImageStudioModel(model)"
                  :disabled="savingVisibility"
                  :label="`${$t('imageStudio.showModel')} · ${model.displayName}`"
                  @update:model-value="setVisible({ id: model.id, showInImages: $event })"
                />
              </div>
              <div class="flex min-w-0 items-center justify-center">
                <IconButton
                  v-if="isImageGenerationModel(model)"
                  show-label
                  class="w-full"
                  :label="$t('models.imageUse')"
                  :disabled="!isImageStudioModel(model)"
                  @click="openImageModel(model)"
                >
                  <ImageIcon class="size-3.5 shrink-0" :stroke-width="1.75" />
                </IconButton>
                <IconButton
                  v-else-if="!modelsStore.isActive(model, providerKeyFor(model))"
                  show-label
                  class="w-full"
                  :label="$t('models.setActive')"
                  :disabled="!model.enabled"
                  @click="setActive(model)"
                >
                  <Star class="size-3.5 shrink-0" :stroke-width="1.75" />
                </IconButton>
              </div>
              <div class="flex min-w-0 items-center justify-center">
                <IconButton
                  v-if="!isImageGenerationModel(model) && !isVideoStudioModel(model)"
                  data-testid="model-test-action"
                  show-label
                  class="w-full"
                  :label="$t('common.test')"
                  @click="openTest(model)"
                >
                  <Zap class="size-3.5 shrink-0" :stroke-width="1.75" />
                </IconButton>
              </div>
              <div class="flex min-w-0 items-center justify-center">
                <IconButton
                  show-label
                  class="w-full"
                  :label="$t('common.edit')"
                  @click="openEdit(model)"
                >
                  <Pencil class="size-3.5 shrink-0" :stroke-width="1.75" />
                </IconButton>
              </div>
              <div class="flex min-w-0 items-center justify-center">
                <IconButton
                  v-if="canDeleteModel(model)"
                  show-label
                  class="w-full"
                  variant="danger"
                  :label="$t('common.delete')"
                  @click="confirmDelete(model)"
                >
                  <Trash2 class="size-3.5 shrink-0" :stroke-width="1.75" />
                </IconButton>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <Dialog
      v-model:open="dialogOpen"
      :title="isEditing ? $t('models.edit') : $t('models.create')"
      wide
    >
      <div class="space-y-2.5">
        <Combobox
          v-model="providerKeyDraft"
          :label="$t('models.fieldProvider')"
          :hint="$t('models.fieldProviderKeyHint')"
          :placeholder="$t('providers.keyPlaceholder')"
          :options="providerKeyOptions"
          mono
        />
        <div class="grid grid-cols-2 gap-3">
          <Combobox
            v-model="form.modelId"
            :label="$t('models.fieldModelId')"
            :placeholder="$t('models.modelIdPlaceholder')"
            :options="modelPresetOptions"
            :error="
              modelIdConflict ? $t('models.modelExists', { id: form.modelId.trim() }) : undefined
            "
            mono
            @select="selectModelPreset"
          />
          <Input
            v-model="form.displayName"
            :label="$t('models.fieldDisplayName')"
            :placeholder="$t('models.displayNamePlaceholder')"
          />
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div class="flex h-[var(--height-input)] items-center justify-between gap-2">
            <span class="text-[12px] text-[var(--text-secondary)]">{{ $t('common.enabled') }}</span>
            <Switch v-model="form.enabled" :label="$t('common.enabled')" />
          </div>
          <div class="flex h-[var(--height-input)] items-center justify-between gap-2">
            <span class="min-w-0 truncate text-[12px] text-[var(--text-secondary)]">{{
              $t('models.useProviderProtocol')
            }}</span>
            <Switch v-model="useProviderProtocol" :label="$t('models.useProviderProtocol')" />
          </div>
        </div>
        <Select
          v-if="!useProviderProtocol"
          v-model="form.protocol"
          :label="$t('models.fieldProtocol')"
          :options="protocolOptions"
        />
        <div class="grid grid-cols-2 gap-3">
          <Input
            v-model="contextWindowStr"
            :label="$t('models.fieldContext')"
            type="number"
            placeholder="—"
          />
          <Input
            v-model="maxOutputStr"
            :label="$t('models.fieldMaxOutput')"
            type="number"
            placeholder="—"
          />
        </div>

        <!-- Capabilities as compact pill toggles (enabled is a Switch above). -->
        <div class="space-y-2">
          <p
            class="text-[10.5px] font-medium uppercase tracking-[0.06em] text-[var(--text-tertiary)]"
          >
            {{ $t('models.colCapabilities') }}
          </p>
          <div class="flex flex-wrap gap-1.5">
            <label
              v-for="opt in [
                { key: 'vision', label: $t('imageOptions.vision') },
                { key: 'tools', label: $t('models.flagTools') },
                { key: 'reasoning', label: $t('models.flagReasoning') },
                { key: 'streaming', label: $t('models.flagStreaming') }
              ] as const"
              :key="opt.key"
              class="inline-flex cursor-pointer items-center gap-1.5 h-[26px] rounded-[var(--radius-sm)] border px-2.5 text-[11.5px] transition-colors duration-[var(--motion-fast)] ease-[var(--ease-out)]"
              :class="
                form[opt.key]
                  ? 'border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)]'
                  : 'border-[var(--border-default)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
              "
            >
              <input v-model="form[opt.key]" type="checkbox" class="sr-only" />
              {{ opt.label }}
            </label>
            <label
              class="inline-flex cursor-pointer items-center gap-1.5 h-[26px] rounded-[var(--radius-sm)] border px-2.5 text-[11.5px] transition-colors duration-[var(--motion-fast)] ease-[var(--ease-out)]"
              :class="
                imageCapability
                  ? 'border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)]'
                  : 'border-[var(--border-default)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
              "
            >
              <input
                type="checkbox"
                class="sr-only"
                :checked="imageCapability"
                data-testid="model-media-image"
                @change="toggleImageCapability"
              />
              {{ $t('models.flagImage') }}
            </label>
            <label
              class="inline-flex cursor-pointer items-center gap-1.5 h-[26px] rounded-[var(--radius-sm)] border px-2.5 text-[11.5px] transition-colors duration-[var(--motion-fast)] ease-[var(--ease-out)]"
              :class="
                videoCapability
                  ? 'border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)]'
                  : 'border-[var(--border-default)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
              "
            >
              <input
                type="checkbox"
                class="sr-only"
                :checked="!!videoCapability"
                data-testid="model-media-video"
                @change="toggleVideoCapability"
              />
              {{ $t('models.flagVideo') }}
            </label>
          </div>

          <div
            v-if="imageCapability || videoCapability"
            class="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
          >
            <Input
              v-model="mediaTimeoutStr"
              :label="$t('models.mediaTimeout')"
              :hint="
                $t('models.mediaTimeoutHint', {
                  fallback: mediaTimeoutSeconds.fallback,
                  min: mediaTimeoutSeconds.min,
                  max: mediaTimeoutSeconds.max
                })
              "
              :placeholder="String(mediaTimeoutSeconds.fallback)"
              data-testid="model-media-timeout"
              mono
            />
          </div>

          <div
            v-if="videoCapability"
            class="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
          >
            <Input
              v-model="promptLimitStr"
              :label="$t('models.promptLimit')"
              :hint="
                $t('models.promptLimitHint', {
                  fallback: DEFAULT_VIDEO_PROMPT_LIMIT,
                  min: MIN_VIDEO_PROMPT_LIMIT,
                  max: MAX_VIDEO_PROMPT_LIMIT
                })
              "
              :placeholder="String(DEFAULT_VIDEO_PROMPT_LIMIT)"
              data-testid="model-prompt-limit"
              mono
            />
          </div>

          <div v-if="videoCapability" class="space-y-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
            <p class="text-[10.5px] text-[var(--text-tertiary)]">{{ $t('models.videoHint') }}</p>
            <div class="flex flex-wrap gap-1.5">
              <label
                v-for="mode in ['t2v', 'i2v'] as const"
                :key="mode"
                class="inline-flex cursor-pointer items-center gap-1.5 h-[26px] rounded-[var(--radius-sm)] border px-2.5 text-[11.5px] transition-colors duration-[var(--motion-fast)] ease-[var(--ease-out)]"
                :class="
                  videoCapability[mode]
                    ? 'border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)]'
                    : 'border-[var(--border-default)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
                "
              >
                <input
                  type="checkbox"
                  class="sr-only"
                  :checked="videoCapability[mode]"
                  :data-testid="'model-video-' + mode"
                  @change="toggleVideoMode(mode)"
                />
                {{ $t(`models.videoMode_${mode}`) }}
              </label>
            </div>
            <Select
              v-model="videoProtocol"
              :label="$t('models.videoProtocol')"
              :options="videoProtocolOptions"
              :hint="$t('models.videoProtocolHint')"
              data-testid="model-video-protocol"
              size="sm"
            />
            <Select
              v-if="videoProtocol === 'openai-videos'"
              :model-value="videoOpenaiReference || 'multipart'"
              :label="$t('models.openaiReference')"
              :options="openaiReferenceOptions"
              :hint="$t('models.openaiReferenceHint')"
              data-testid="model-video-openai-reference"
              size="sm"
              @update:model-value="
                (value) => (videoOpenaiReference = value as 'multipart' | 'json')
              "
            />
            <p
              v-if="openaiRelayWarning"
              class="text-[10.5px] text-[var(--text-tertiary)]"
              data-testid="model-video-relay-hint"
            >
              {{ $t('models.openaiReferenceRelayHint') }}
            </p>
            <label v-if="videoProtocol === 'custom-json'" class="block space-y-1">
              <span class="text-[11.5px] text-[var(--text-secondary)]">
                {{ $t('models.videoCustomJson') }}
              </span>
              <textarea
                v-model="videoCustomJson"
                rows="8"
                spellcheck="false"
                data-testid="model-video-custom-json"
                class="w-full rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-2 font-[family-name:var(--font-mono)] text-[11px] text-[var(--text-primary)]"
                :placeholder="'{ &quot;createPath&quot;: &quot;/task&quot;, &quot;queryPath&quot;: &quot;/task/{taskId}&quot;, &quot;response&quot;: { &quot;taskId&quot;: &quot;data.id&quot; } }'"
              />
              <span class="block text-[10.5px] text-[var(--text-tertiary)]">
                {{ $t('models.videoCustomJsonHint') }}
              </span>
            </label>
            <div class="space-y-1.5 border-t border-[var(--border-subtle)] pt-2">
              <p class="text-[10.5px] text-[var(--text-tertiary)]">
                {{ $t('models.videoParamsHint') }}
              </p>
              <div
                v-for="name in VIDEO_PARAMETER_NAMES"
                :key="name"
                class="grid grid-cols-[minmax(0,1fr)_132px_minmax(0,1fr)] items-end gap-2"
              >
                <Input
                  v-model="videoParams[name].fallback"
                  :label="$t(`models.videoParam_${name}`)"
                  :placeholder="$t('models.videoParamDefault')"
                  :data-testid="'model-video-default-' + name"
                  mono
                />
                <Select
                  v-model="videoParams[name].mode"
                  :label="$t('models.videoParamMode')"
                  :options="videoParamModeOptions"
                  :data-testid="'model-video-mode-' + name"
                  size="sm"
                />
                <Input
                  v-if="videoParams[name].mode === 'override'"
                  v-model="videoParams[name].override"
                  :label="$t('models.videoParamValue')"
                  :data-testid="'model-video-override-' + name"
                  mono
                />
              </div>
            </div>
            <div
              v-if="videoCapability"
              class="space-y-1.5 border-t border-[var(--border-subtle)] pt-2"
            >
              <p class="text-[10.5px] text-[var(--text-tertiary)]">
                {{ $t('models.videoConstraintsHint') }}
              </p>
              <div class="grid grid-cols-3 gap-2">
                <Input
                  v-model="videoConstraints.duration"
                  :label="$t('models.videoConstraintsDuration')"
                  :placeholder="$t('models.videoConstraintsDurationPlaceholder')"
                  data-testid="model-video-constraint-duration"
                  mono
                />
                <Input
                  v-model="videoConstraints.aspectRatio"
                  :label="$t('models.videoConstraintsAspectRatio')"
                  :placeholder="$t('models.videoConstraintsAspectRatioPlaceholder')"
                  data-testid="model-video-constraint-aspect-ratio"
                  mono
                />
                <Input
                  v-model="videoConstraints.resolution"
                  :label="$t('models.videoConstraintsResolution')"
                  :placeholder="$t('models.videoConstraintsResolutionPlaceholder')"
                  data-testid="model-video-constraint-resolution"
                  mono
                />
              </div>
            </div>
          </div>
          <p v-if="isChatImageModel(form.modelId)" class="text-xs text-[var(--text-secondary)]">
            {{ $t('imageOptions.stepHint') }}
          </p>
        </div>

        <button
          type="button"
          class="text-[11.5px] text-[var(--text-tertiary)] transition-colors hover:text-[var(--accent)]"
          @click="showAdvanced = !showAdvanced"
        >
          {{ showAdvanced ? $t('models.hideAdvanced') : $t('models.showAdvanced') }}
        </button>
        <div
          v-if="showAdvanced"
          class="space-y-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
        >
          <p class="text-[10.5px] text-[var(--text-tertiary)]">
            {{ $t('models.thinkingLevelsHint') }}
          </p>
          <div class="grid grid-cols-2 gap-2">
            <label
              v-for="level in PI_THINKING_LEVELS"
              :key="level"
              class="flex flex-col gap-1 text-[11px]"
            >
              <span class="font-[family-name:var(--font-mono)] text-[var(--text-secondary)]">{{
                level
              }}</span>
              <Input v-model="thinkingMap[level]" :placeholder="level" mono />
            </label>
          </div>
        </div>
      </div>
      <template #footer>
        <Button variant="ghost" @click="dialogOpen = false">
          {{ $t('common.cancel') }}
        </Button>
        <Button variant="primary" :disabled="modelIdConflict" :loading="saving" @click="save">
          {{ $t('common.save') }}
        </Button>
      </template>
    </Dialog>

    <Dialog
      v-model:open="batchOpen"
      :title="$t('models.batchCapabilities')"
      :description="$t('models.batchCapabilitiesHint')"
    >
      <div class="space-y-3">
        <p class="text-[12px] text-[var(--text-secondary)]" data-testid="models-batch-count">
          {{ $t('models.batchSelection', { count: selectedIds.length }) }}
        </p>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="capability in BATCH_CAPABILITIES"
            :key="capability.key"
            type="button"
            class="inline-flex h-[26px] items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 text-[11.5px] transition-colors duration-[var(--motion-fast)] ease-[var(--ease-out)]"
            :class="
              batchDraft[capability.key] === true
                ? 'border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)]'
                : batchDraft[capability.key] === false
                  ? 'border-[var(--border-strong)] bg-[var(--bg-hover)] text-[var(--text-primary)] line-through'
                  : 'border-[var(--border-default)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
            "
            :data-testid="`models-batch-${capability.key}`"
            :aria-label="$t(capability.label)"
            :aria-pressed="batchDraft[capability.key] === true"
            @click="cycleBatchCapability(capability.key)"
          >
            {{ $t(capability.label) }}
            <span
              v-if="batchDraft[capability.key] !== null"
              class="text-[10.5px] tabular-nums opacity-70"
            >
              {{ batchDraft[capability.key] ? $t('models.batchOn') : $t('models.batchOff') }}
            </span>
          </button>
        </div>
        <p class="text-[10.5px] text-[var(--text-tertiary)]">
          {{ $t('models.batchCycleHint') }}
        </p>
        <div v-if="batchVideoRoutingVisible" class="grid gap-3">
          <button
            type="button"
            class="inline-flex h-[26px] w-fit items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 text-[11.5px] transition-colors duration-[var(--motion-fast)] ease-[var(--ease-out)]"
            :class="
              batchVideoI2v === true
                ? 'border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)]'
                : batchVideoI2v === false
                  ? 'border-[var(--border-strong)] bg-[var(--bg-hover)] text-[var(--text-primary)] line-through'
                  : 'border-[var(--border-default)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
            "
            data-testid="models-batch-video-i2v"
            :aria-label="$t('models.videoMode_i2v')"
            :aria-pressed="batchVideoI2v === true"
            @click="cycleBatchVideoI2v"
          >
            {{ $t('models.videoMode_i2v') }}
            <span v-if="batchVideoI2v !== null" class="text-[10.5px] tabular-nums opacity-70">
              {{ batchVideoI2v ? $t('models.batchOn') : $t('models.batchOff') }}
            </span>
          </button>
          <Select
            v-model="batchVideoProtocol"
            :label="$t('models.videoProtocol')"
            :options="batchProtocolOptions"
            :hint="$t('models.videoProtocolHint')"
            size="sm"
            data-testid="models-batch-video-protocol"
          />
        </div>
        <Input
          v-if="batchTimeoutVisible"
          v-model="batchTimeoutStr"
          :label="$t('models.mediaTimeout')"
          :hint="
            $t('models.batchTimeoutHint', {
              fallback: mediaTimeoutSeconds.fallback,
              min: mediaTimeoutSeconds.min,
              max: mediaTimeoutSeconds.max
            })
          "
          :placeholder="String(mediaTimeoutSeconds.fallback)"
          data-testid="models-batch-timeout"
          mono
        />
      </div>
      <template #footer>
        <Button variant="ghost" @click="batchOpen = false">
          {{ $t('common.cancel') }}
        </Button>
        <Button
          variant="primary"
          data-testid="models-batch-apply"
          :disabled="!batchChangedCount"
          :loading="batchSaving"
          @click="applyBatchCapabilities"
        >
          {{ $t('common.save') }}
        </Button>
      </template>
    </Dialog>

    <Dialog
      v-model:open="deleteOpen"
      :title="$t('models.deleteTitle')"
      :description="$t('models.deleteConfirm', { name: deletingModel?.displayName ?? '' })"
    >
      <template #footer>
        <Button variant="ghost" @click="deleteOpen = false">
          {{ $t('common.cancel') }}
        </Button>
        <Button variant="danger" @click="doDelete">
          {{ $t('common.delete') }}
        </Button>
      </template>
    </Dialog>

    <Dialog
      v-model:open="testOpen"
      :title="$t('providers.testTitle')"
      :description="
        testingModel ? `${providerKeyFor(testingModel) ?? ''} / ${testingModel.modelId}` : undefined
      "
    >
      <div class="space-y-3">
        <p class="text-[12px] text-[var(--text-secondary)]">
          {{ $t('providers.testModelHint') }}
        </p>
        <ProviderConnectionDetails v-if="testResult" :result="testResult" />
      </div>
      <template #footer>
        <Button variant="ghost" @click="testOpen = false">
          {{ $t('common.close') }}
        </Button>
        <Button variant="primary" :loading="testLoading" @click="runTest">
          {{ $t('providers.testRun') }}
        </Button>
      </template>
    </Dialog>
  </div>
</template>
