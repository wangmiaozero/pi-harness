<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import {
  ArrowUp,
  Clapperboard,
  ImagePlus,
  LoaderCircle,
  RefreshCw,
  Square,
  X
} from '@lucide/vue'
import { useI18n } from 'vue-i18n'
import type {
  VideoParameterConstraints,
  VideoSourceImage,
  VideoTaskView
} from '@shared/video/types'
import { isVideoStudioModel, resolveVideoCapabilities } from '@shared/models/video-model'
import { parseVideoPrompt, videoPromptMatches } from '@shared/video/prompt-parameters'
import { resolveVideoPromptLimit, videoPromptLength } from '@shared/video/prompt-limit'
import {
  normalizeAssistantName,
  normalizeUserName
} from '@shared/constants/chat-participants'
import { useModelsStore } from '@renderer/stores/models'
import { useProvidersStore } from '@renderer/stores/providers'
import { useSettingsStore } from '@renderer/stores/settings'
import { useMediaOutput } from '@renderer/features/media-output/use-media-output'
import { useVideoStudio, type VideoTimelineEntry } from '@renderer/features/video-studio/store'
import { useMediaSessions } from '@renderer/features/media-sessions/store'
import {
  readVideoSourceImage,
  sourceImageFromDataUrl,
  VIDEO_SOURCE_MIME_TYPES
} from '@renderer/features/video-studio/source-image'
import ComposerModelPicker from '@renderer/components/chat/ComposerModelPicker.vue'
import Button from '@renderer/components/ui/Button.vue'
import Switch from '@renderer/components/ui/Switch.vue'
import Textarea from '@renderer/components/ui/Textarea.vue'

const { t, te } = useI18n()
const studio = useVideoStudio()
const mediaSessions = useMediaSessions()
const models = useModelsStore()
const providers = useProvidersStore()
const settings = useSettingsStore()
const output = useMediaOutput()

const selected = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const thread = ref<HTMLElement | null>(null)
const sourceError = ref('')

const userName = computed(() => normalizeUserName(settings.settings?.userName))
const assistantName = computed(() => normalizeAssistantName(settings.settings?.assistantName))

const modelOptions = computed(() => {
  const providerNames = new Map(providers.items.map((provider) => [provider.id, provider]))
  const counts = new Map<string, number>()
  for (const provider of providers.items) {
    const name = provider.displayName || provider.key
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return models.items.flatMap((model) => {
    if (!isVideoStudioModel(model)) return []
    const provider = providerNames.get(model.providerId)
    if (!provider) return []
    const name = provider.displayName || provider.key
    return [
      {
        value: model.id,
        label: model.displayName || model.modelId,
        group: (counts.get(name) ?? 0) > 1 ? `${name} · ${provider.key}` : name
      }
    ]
  })
})

const activeModel = computed(() => modelOptions.value.find((option) => option.value === selected.value))
const selectedDefinition = computed(() => models.items.find((model) => model.id === selected.value))
const capabilities = computed(() => resolveVideoCapabilities(selectedDefinition.value))
const selectedProviderKey = computed(() => {
  const definition = selectedDefinition.value
  if (!definition) return ''
  return providers.items.find((provider) => provider.id === definition.providerId)?.key ?? ''
})

/** Keep the selection valid when models load, disappear or get renamed. */
watch(
  modelOptions,
  (options) => {
    if (options.length === 0) {
      if (selected.value) selected.value = ''
      return
    }
    if (!options.some((option) => option.value === selected.value)) selected.value = options[0]!.value
  },
  { immediate: true }
)

const noModels = computed(() => modelOptions.value.length === 0)
/** The uploaded reference image is what decides text-to-video vs image-to-video. */
const mode = computed<'t2v' | 'i2v'>(() => (studio.source ? 'i2v' : 't2v'))
const modeAllowed = computed(() =>
  mode.value === 'i2v' ? capabilities.value.i2v : capabilities.value.t2v
)
const selectedConstraints = computed(() => selectedDefinition.value?.video?.constraints)
const parsed = computed(() => parseVideoPrompt(studio.prompt, selectedConstraints.value))
const parsedChips = computed(() =>
  videoPromptMatches(parsed.value).map((match) => ({
    key: match.key,
    value:
      match.key === 'duration'
        ? `${match.value}${t('videoStudio.fields.durationUnit')}`
        : match.value
  }))
)
/**
 * The model's own accepted values, taken from its models.json `video` block.
 * Absent blocks show nothing: there is no shared list to advertise.
 */
const constraintHints = computed(() => {
  const constraints = selectedConstraints.value
  if (!constraints) return []
  const hints: { key: string; label: string }[] = []
  const duration = constraints.duration
  const durationText = duration?.values?.length
    ? duration.values.join(' / ')
    : duration?.min !== undefined || duration?.max !== undefined
      ? `${duration?.min ?? ''}-${duration?.max ?? ''}`
      : ''
  if (durationText)
    hints.push({
      key: 'duration',
      label: t('videoStudio.constraints.duration', {
        values: `${durationText}${t('videoStudio.fields.durationUnit')}`
      })
    })
  if (constraints.aspectRatio?.values?.length)
    hints.push({
      key: 'aspectRatio',
      label: t('videoStudio.constraints.aspectRatio', {
        values: constraints.aspectRatio.values.join(' / ')
      })
    })
  if (constraints.resolution?.values?.length)
    hints.push({
      key: 'resolution',
      label: t('videoStudio.constraints.resolution', {
        values: constraints.resolution.values.join(' / ')
      })
    })
  return hints
})
const blockedReason = computed(() => {
  if (!selectedDefinition.value || modeAllowed.value) return ''
  // Name the mode the model actually supports, not the one that was requested.
  return mode.value === 'i2v' ? 'videoStudio.blockedT2v' : 'videoStudio.blockedI2v'
})
/** Precheck: no attach button on a model that would only pay for text-to-video. */
const i2vUnavailable = computed(() => !!selectedDefinition.value && !capabilities.value.i2v)
/** Vendors reject a long prompt only after the paid task exists, so it is blocked here. */
const promptLimit = computed(() =>
  resolveVideoPromptLimit(selectedDefinition.value?.video?.maxPromptLength, true)
)
const promptLength = computed(() => videoPromptLength(studio.prompt))
const promptOverLimit = computed(
  () => promptLimit.value !== null && promptLength.value > promptLimit.value
)

const canSend = computed(
  () =>
    !!activeModel.value &&
    !studio.running &&
    !!studio.prompt.trim() &&
    !promptOverLimit.value &&
    modeAllowed.value &&
    !!selectedProviderKey.value
)

const imagePreview = computed(() =>
  studio.source ? `data:${studio.source.mimeType};base64,${studio.source.base64}` : ''
)

async function pickSource(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  sourceError.value = ''
  try {
    const image: VideoSourceImage = await readVideoSourceImage(file)
    studio.setSource(image, URL.createObjectURL(file))
  } catch (failure) {
    sourceError.value = failure instanceof Error ? failure.message : String(failure)
  }
}

function clearSource(): void {
  if (studio.sourceUrl) URL.revokeObjectURL(studio.sourceUrl)
  studio.setSource(null)
  sourceError.value = ''
}

function statusLabel(task: VideoTaskView): string {
  const key = `videoStudio.status.${task.status}`
  return te(key) ? t(key) : task.status
}

function nextActionLabel(task: VideoTaskView): string {
  const key = `videoStudio.next.${task.nextAction}`
  return te(key) ? t(key) : ''
}

function modeLabel(entry: VideoTimelineEntry): string {
  return t(`videoStudio.modes.${entry.task?.mode ?? entry.mode}`)
}

/** What the create request actually carried, so a silent relay drop is visible. */
function submitLabel(task: VideoTaskView): string {
  const fields = task.submit?.fields ?? []
  return t('videoStudio.submitFields', {
    form: t(`videoStudio.submitForm.${task.submit?.form ?? 'json'}`),
    fields: fields.length ? fields.join(', ') : t('videoStudio.submitNoFields')
  })
}

async function scrollToLatest(): Promise<void> {
  await nextTick()
  const element = thread.value
  if (element) element.scrollTop = element.scrollHeight
}

watch(
  () => studio.visibleEntries.length,
  () => void scrollToLatest()
)
watch(
  () => studio.visibleEntries.at(-1)?.task?.status,
  () => void scrollToLatest()
)

function send(): void {
  if (!canSend.value) return
  const hints = parsed.value
  const prompt = studio.prompt.trim()
  void studio.run({
    providerKey: selectedProviderKey.value,
    modelId: selectedDefinition.value!.modelId,
    prompt,
    mode: mode.value,
    ...(studio.source ? { sourceImage: studio.source } : {}),
    ...(imagePreview.value ? { imageUrl: imagePreview.value } : {}),
    ...(hints.size ? { size: hints.size } : {}),
    ...(hints.aspectRatio ? { aspectRatio: hints.aspectRatio } : {}),
    ...(hints.resolution ? { resolution: hints.resolution } : {}),
    ...(hints.duration !== undefined ? { duration: hints.duration } : {}),
    // The switch is an instruction, not a default: off must ask the provider
    // for a silent video, so the boolean is always sent.
    generateAudio: studio.generateAudio,
    ...(output.scope.value === 'project' && output.projectRoot.value
      ? { target: { scope: 'project' as const, projectRoot: output.projectRoot.value } }
      : { target: { scope: 'session' as const } })
  })
  // The turn keeps its own copy of the prompt and thumbnail.
  studio.prompt = ''
  clearSource()
  void scrollToLatest()
}

/** The accepted values of a model that a restored turn refers to. */
function constraintsFor(
  providerKey: string,
  modelId: string
): VideoParameterConstraints | undefined {
  const providerId = providers.items.find((provider) => provider.key === providerKey)?.id
  if (!providerId) return undefined
  return models.items.find(
    (model) => model.providerId === providerId && model.modelId === modelId
  )?.video?.constraints
}

/**
 * A create request that never answered leaves a record without a task id, and
 * the fingerprint guard refuses to pay twice for it. The only way forward is
 * an explicit second attempt, so the turn offers one after the user has checked
 * the provider's usage log.
 */
function canRegenerate(entry: VideoTimelineEntry): boolean {
  return entry.task?.nextAction === 'check_usage_logs' && !studio.running
}

/**
 * A turn can only be re-queried once the provider handed back a task id. A
 * create request with an unknown outcome has none, so offering the read-only
 * resume for it would be a button that cannot do anything.
 */
function canQuery(entry: VideoTimelineEntry): boolean {
  return !!entry.task?.taskId
}

/** A hint without an action it can start is noise, so the block needs a button. */
function hasReplyActions(entry: VideoTimelineEntry): boolean {
  return canRegenerate(entry) || canQuery(entry)
}

async function regenerate(entry: VideoTimelineEntry): Promise<void> {
  const task = entry.task
  if (!task || studio.running) return
  const prompt = (task.prompt || entry.prompt).trim()
  if (!prompt) return
  const hints = parseVideoPrompt(prompt, constraintsFor(task.providerKey, task.modelId))
  // The composer was cleared when the turn was sent; the entry kept the picture.
  const source = sourceImageFromDataUrl(entry.imageUrl) ?? studio.source
  if (task.mode === 'i2v' && !source) {
    studio.prompt = prompt
    sourceError.value = 'videoStudio.regenerateNeedsImage'
    return
  }
  await studio.run({
    providerKey: task.providerKey,
    modelId: task.modelId,
    prompt,
    mode: task.mode,
    ...(source ? { sourceImage: source } : {}),
    ...(entry.imageUrl ? { imageUrl: entry.imageUrl } : {}),
    ...(hints.size ? { size: hints.size } : {}),
    ...(hints.aspectRatio ? { aspectRatio: hints.aspectRatio } : {}),
    ...(hints.resolution ? { resolution: hints.resolution } : {}),
    ...(hints.duration !== undefined ? { duration: hints.duration } : {}),
    generateAudio: studio.generateAudio,
    ...(output.scope.value === 'project' && output.projectRoot.value
      ? { target: { scope: 'project' as const, projectRoot: output.projectRoot.value } }
      : { target: { scope: 'session' as const } }),
    resubmit: true
  })
  void scrollToLatest()
}

function handleKey(event: KeyboardEvent): void {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  send()
}

onMounted(() => {
  mediaSessions.ensure('video')
  void models.fetchList()
  void providers.fetchList()
  void studio.loadTasks()
  void scrollToLatest()
})
</script>

<template>
  <div class="video-studio" data-testid="video-studio">
    <main ref="thread" class="video-studio__thread" data-testid="video-studio-thread">
      <div class="video-studio__stream">
        <p v-if="noModels" class="video-studio__hint" data-testid="video-studio-no-models">
          {{ t('videoStudio.noModels') }}
        </p>
        <p
          v-else-if="studio.visibleEntries.length === 0 && !studio.loading"
          class="video-studio__empty"
          data-testid="video-studio-empty"
        >
          <Clapperboard class="size-6" aria-hidden="true" />
          {{ t('videoStudio.empty') }}
        </p>

        <template v-for="entry in studio.visibleEntries" :key="entry.key">
          <article
            v-if="entry.prompt || entry.imageUrl"
            class="video-studio__turn"
            data-message-role="user"
            data-testid="video-studio-user"
          >
            <p class="video-studio__role-label">
              <span class="video-studio__role-badge">{{ userName }}</span>
            </p>
            <div class="video-studio__bubble">
              <p v-if="entry.prompt" class="video-studio__prompt-copy">{{ entry.prompt }}</p>
              <img v-if="entry.imageUrl" :src="entry.imageUrl" alt="" class="video-studio__thumb" />
              <p class="video-studio__turn-meta">{{ modeLabel(entry) }}</p>
            </div>
          </article>

          <article
            class="video-studio__turn"
            data-message-role="assistant"
            data-testid="video-studio-assistant"
          >
            <p class="video-studio__role-label">
              <span class="video-studio__role-badge">{{ assistantName }}</span>
            </p>

            <div v-if="entry.error" class="video-studio__error" role="alert">
              {{ entry.error }}
            </div>

            <div v-else-if="!entry.task && entry.pending" class="video-studio__pending" role="status">
              <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
              <span data-testid="video-studio-running">{{ t('videoStudio.running') }}</span>
            </div>

            <p v-else-if="!entry.task" class="video-studio__reply-copy">
              {{ t('videoStudio.stopped') }}
            </p>

            <div v-else-if="entry.task" class="video-studio__reply">
              <p class="video-studio__reply-head">
                <span class="video-studio__status" :data-status="entry.task.status">
                  {{ statusLabel(entry.task) }}
                </span>
                <span class="video-studio__reply-model">{{ entry.task.modelId }}</span>
              </p>
              <progress
                v-if="entry.task.progress !== null && entry.task.status !== 'completed'"
                class="video-studio__progress"
                :value="entry.task.progress"
                max="100"
              />
              <p v-if="entry.task.message" class="video-studio__reply-copy">
                {{ entry.task.message }}
              </p>
              <p v-if="entry.task.error" class="video-studio__error">{{ entry.task.error }}</p>
              <p
                v-if="entry.task.submit"
                class="video-studio__turn-meta"
                :data-testid="`video-studio-submit-${entry.task.operationId}`"
              >
                {{ submitLabel(entry.task) }}
              </p>

              <figure v-if="entry.task.mediaUrl" class="video-studio__video">
                <video
                  :src="entry.task.mediaUrl"
                  controls
                  preload="metadata"
                  :aria-label="entry.task.modelId"
                  data-testid="video-studio-video"
                />
                <figcaption>
                  <code v-if="entry.task.savedTo" :title="entry.task.savedTo">
                    {{ entry.task.savedTo }}
                  </code>
                </figcaption>
              </figure>

              <div v-if="hasReplyActions(entry)" class="video-studio__reply-actions">
                <p v-if="nextActionLabel(entry.task)" class="video-studio__reply-copy">
                  {{ nextActionLabel(entry.task) }}
                </p>
                <Button
                  v-if="canRegenerate(entry)"
                  type="button"
                  variant="ghost"
                  size="sm"
                  :data-testid="`video-studio-regenerate-${entry.task.operationId}`"
                  @click="regenerate(entry)"
                >
                  <RefreshCw class="size-3.5" aria-hidden="true" />
                  {{ t('videoStudio.regenerate') }}
                </Button>
                <Button
                  v-if="canQuery(entry) && entry.task.operationId"
                  type="button"
                  variant="ghost"
                  size="sm"
                  :data-testid="`video-studio-query-${entry.task.operationId}`"
                  @click="studio.query(entry.task.operationId)"
                >
                  <RefreshCw class="size-3.5" aria-hidden="true" />
                  {{
                    entry.task.nextAction === 'retry_download'
                      ? t('videoStudio.retryDownload')
                      : t('videoStudio.resume')
                  }}
                </Button>
              </div>
            </div>
          </article>
        </template>
      </div>
    </main>

    <footer class="video-studio__dock">
      <form class="video-studio__composer" @submit.prevent="send">
        <div v-if="studio.source" class="video-studio__attachment">
          <img :src="imagePreview" alt="" />
          <span :title="studio.source.fileName">{{ studio.source.fileName }}</span>
          <button type="button" :aria-label="t('videoStudio.clearImage')" @click="clearSource()">
            <X class="size-4" aria-hidden="true" />
          </button>
        </div>

        <div class="video-studio__input-row">
          <input
            ref="fileInput"
            type="file"
            class="sr-only"
            :accept="VIDEO_SOURCE_MIME_TYPES.join(',')"
            data-testid="video-studio-source-input"
            @change="pickSource"
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            :disabled="!capabilities.i2v"
            :aria-label="
              capabilities.i2v
                ? t(studio.source ? 'videoStudio.replaceImage' : 'videoStudio.selectImage')
                : t('videoStudio.blockedT2v')
            "
            :title="
              capabilities.i2v
                ? t(studio.source ? 'videoStudio.replaceImage' : 'videoStudio.selectImage')
                : t('videoStudio.blockedT2v')
            "
            data-testid="video-studio-attach"
            @click="fileInput?.click()"
          >
            <ImagePlus class="size-[18px]" aria-hidden="true" />
          </Button>
          <div class="video-studio__input">
            <Textarea
              v-model="studio.prompt"
              :aria-label="t('videoStudio.promptPlaceholder')"
              :placeholder="
                studio.source
                  ? t('videoStudio.motionPromptPlaceholder')
                  : t('videoStudio.promptPlaceholder')
              "
              :rows="1"
              :maxlength="8000"
              data-testid="video-studio-prompt"
              @keydown="handleKey"
            />
          </div>
          <div class="video-studio__parsed" data-testid="video-studio-parsed">
            <span
              v-for="chip in parsedChips"
              :key="chip.key"
              class="video-studio__chip"
              :data-testid="'video-studio-chip-' + chip.key"
            >
              {{ chip.value }}
            </span>
          </div>
          <!-- Model and audio sit on the input row, right before send. -->
          <div class="video-studio__options">
            <ComposerModelPicker
              v-model:model="selected"
              :options="modelOptions"
              :show-thinking="false"
              ghost
              :aria-label="t('videoStudio.model')"
              test-id="video-studio-model"
              class="video-studio__model"
            />
            <label class="video-studio__audio">
              <Switch
                v-model="studio.generateAudio"
                :label="t('videoStudio.fields.generateAudio')"
                data-testid="video-studio-audio"
              />
              <span>{{ t('videoStudio.fields.generateAudio') }}</span>
            </label>
          </div>
          <Button
            v-if="studio.running"
            type="button"
            variant="secondary"
            :aria-label="t('videoStudio.stop')"
            :title="t('videoStudio.stop')"
            data-testid="video-studio-stop"
            @click="studio.stop()"
          >
            <Square class="size-3.5 fill-current" aria-hidden="true" />
          </Button>
          <Button
            v-else
            type="submit"
            variant="primary"
            :disabled="!canSend"
            :aria-label="t('videoStudio.create')"
            :title="t('videoStudio.create')"
            data-testid="video-studio-generate"
          >
            <ArrowUp class="size-4" aria-hidden="true" />
          </Button>
        </div>

        <p
          v-if="i2vUnavailable"
          class="video-studio__hint"
          data-testid="video-studio-i2v-unavailable"
        >
          {{ t('videoStudio.i2vDisabled') }}
        </p>
        <p v-if="blockedReason" class="video-studio__error" data-testid="video-studio-mode-blocked">
          {{ t(blockedReason) }}
        </p>
        <p v-if="promptOverLimit" class="video-studio__error" data-testid="video-studio-prompt-limit">
          {{ t('videoStudio.promptTooLong', { limit: promptLimit }) }}
        </p>
        <p
          v-else-if="promptLimit !== null && promptLength > 0"
          class="video-studio__hint"
          data-testid="video-studio-prompt-count"
        >
          {{ t('videoStudio.promptCount', { used: promptLength, limit: promptLimit }) }}
        </p>
        <p
          v-if="constraintHints.length"
          class="video-studio__hint"
          data-testid="video-studio-constraints"
        >
          <span v-for="hint in constraintHints" :key="hint.key" class="video-studio__constraint">
            {{ hint.label }}
          </span>
        </p>
        <p v-if="sourceError" class="video-studio__error">{{ t(sourceError) }}</p>
      </form>
    </footer>
  </div>
</template>

<style scoped>
.video-studio {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--bg-workspace);
  color: var(--text-primary);
}
.video-studio__thread {
  flex: 1;
  min-height: 0;
  overflow: auto;
  scrollbar-gutter: stable;
}
.video-studio__stream {
  width: min(100%, 860px);
  margin: 0 auto;
  padding: 20px clamp(16px, 4vw, 40px) 180px;
}
.video-studio__hint,
.video-studio__empty {
  font-size: 12.5px;
  color: var(--text-secondary);
}
.video-studio__constraint + .video-studio__constraint::before {
  content: '·';
  margin: 0 6px;
  color: var(--text-tertiary);
}
.video-studio__empty {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 220px;
}
.video-studio__turn {
  margin-bottom: 12px;
}
.video-studio__role-label {
  display: flex;
  align-items: center;
  margin: 0 0 6px;
  color: var(--text-tertiary);
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}
.video-studio__turn[data-message-role='user'] .video-studio__role-label {
  justify-content: flex-end;
  color: var(--accent);
}
.video-studio__role-badge {
  display: inline-flex;
  align-items: center;
  min-height: 21px;
  padding: 2px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--bg-surface-raised) 78%, transparent);
}
.video-studio__turn[data-message-role='user'] .video-studio__role-badge {
  background: var(--accent-tint);
  color: var(--accent);
}
.video-studio__bubble {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: fit-content;
  max-width: min(100%, 600px);
  margin-left: auto;
  padding: 10px 14px;
  border-radius: var(--message-radius) var(--message-radius) var(--radius-xs) var(--message-radius);
  background: color-mix(in oklab, var(--accent) 5%, var(--bg-surface-raised));
  box-shadow: var(--shadow-sm);
}
.video-studio__prompt-copy {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.video-studio__thumb {
  width: 96px;
  height: 64px;
  object-fit: cover;
  border-radius: 7px;
  border: 1px solid var(--border-default);
}
.video-studio__turn-meta {
  margin: 0;
  font-size: 11px;
  color: var(--text-tertiary);
}
.video-studio__reply {
  display: flex;
  flex-direction: column;
  gap: 7px;
  max-width: min(100%, 640px);
  padding: 4px 2px;
}
.video-studio__reply-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 12px;
}
.video-studio__status {
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--bg-hover);
  color: var(--text-secondary);
  font-size: 11px;
}
.video-studio__status[data-status='completed'] {
  color: var(--accent);
  background: var(--accent-tint);
}
.video-studio__status[data-status='failed'],
.video-studio__status[data-status='cancelled'] {
  color: var(--danger, #d9534f);
}
.video-studio__reply-model {
  font-weight: 550;
}
.video-studio__reply-copy {
  margin: 0;
  font-size: 12px;
  color: var(--text-secondary);
  overflow-wrap: anywhere;
}
.video-studio__progress {
  width: min(100%, 320px);
  height: 4px;
}
.video-studio__video {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
}
.video-studio__video video {
  width: min(100%, 520px);
  border-radius: var(--message-radius);
  background: #000;
}
.video-studio__video code {
  display: block;
  max-width: min(100%, 520px);
  font-size: 10.5px;
  color: var(--text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.video-studio__reply-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.video-studio__pending {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--accent);
}
.video-studio__error {
  margin: 0;
  font-size: 12px;
  color: var(--danger, #d9534f);
  overflow-wrap: anywhere;
}
.video-studio__dock {
  position: absolute;
  z-index: 5;
  inset: auto 0 18px;
  padding-inline: clamp(16px, 5vw, 48px);
  pointer-events: none;
}
.video-studio__composer {
  display: grid;
  gap: 6px;
  max-width: 790px;
  margin: 0 auto;
  padding: 8px 10px;
  border: 1px solid var(--border-subtle);
  border-radius: 14px;
  background: var(--bg-surface-raised);
  box-shadow:
    0 8px 28px #19113926,
    var(--control-shadow);
  pointer-events: auto;
}
.video-studio__attachment {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
  color: var(--text-secondary);
}
.video-studio__attachment img {
  width: 44px;
  height: 32px;
  object-fit: cover;
  border-radius: 6px;
}
.video-studio__attachment span {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.video-studio__attachment button {
  color: var(--text-tertiary);
}
.video-studio__input-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.video-studio__input {
  flex: 1 1 160px;
  min-width: 0;
}
.video-studio__input :deep(textarea) {
  min-height: 32px;
  max-height: 118px;
  field-sizing: content;
  resize: none;
  border: 0;
  background: transparent;
  box-shadow: none;
  font-size: 14px;
}
.video-studio__options {
  display: flex;
  align-items: center;
  gap: 5px;
}
.video-studio__model {
  min-width: 132px;
  max-width: 240px;
}
.video-studio__parsed {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
.video-studio__chip {
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid var(--border-default);
  font-size: 11px;
  line-height: 20px;
  color: var(--text-secondary);
}
.video-studio__audio {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--text-secondary);
}
</style>
