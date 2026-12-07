<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import {
  ArrowUp,
  ChevronDown,
  Image,
  Images,
  LoaderCircle,
  Plus,
  Square,
  X
} from '@lucide/vue'
import { PopoverContent, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import {
  IMAGE_QUALITIES,
  isGptImageModel,
  isImageGenerationModel,
  isImageStudioModel
} from '@shared/models/image-model'
import { isSelectableChatGptModel } from '@shared/providers/account-management'
import {
  normalizeAssistantName,
  normalizeUserName
} from '@shared/constants/chat-participants'
import { useChatGptAccounts } from '@renderer/stores/chatgpt-accounts'
import { useModelsStore } from '@renderer/stores/models'
import { useProvidersStore } from '@renderer/stores/providers'
import { useSettingsStore } from '@renderer/stores/settings'
import { askConfirm } from '@renderer/composables/useConfirmDialog'
import { useImageStudio } from '@renderer/features/image-studio/store'
import { useMediaSessions } from '@renderer/features/media-sessions/store'
import type { StudioImage } from '@renderer/features/image-studio/library'
import {
  imageDownloadName,
  readImageDataUrl,
  readReferenceImage,
  REFERENCE_MIME_TYPES
} from '@renderer/features/image-studio/image-files'
import StudioImageCard from '@renderer/features/image-studio/StudioImageCard.vue'
import ChatImagePreview from '@renderer/components/chat/ChatImagePreview.vue'
import ComposerModelPicker from '@renderer/components/chat/ComposerModelPicker.vue'
import Button from '@renderer/components/ui/Button.vue'
import Textarea from '@renderer/components/ui/Textarea.vue'

const props = defineProps<{ embedded?: boolean }>()
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const studio = useImageStudio()
const mediaSessions = useMediaSessions()
const models = useModelsStore()
const providers = useProvidersStore()
const chatGpt = useChatGptAccounts()
const settings = useSettingsStore()
const accountsReady = ref(false)
const thread = ref<HTMLElement | null>(null)
const userName = computed(() => normalizeUserName(settings.settings?.userName))
const assistantName = computed(() => normalizeAssistantName(settings.settings?.assistantName))
/** The gallery is a chat-style thread: oldest turn first, newest at the bottom. */
const threadImages = computed(() => [...studio.galleryImages].reverse())
/** A failed turn only belongs to the media session it was sent from. */
const failedTurn = computed(() => {
  const turn = studio.failedTurn
  if (!turn) return null
  const active = mediaSessions.active.image ?? null
  return mediaSessions.ownerOf('image', turn.sessionId) === active ? turn : null
})

const input = ref<HTMLInputElement | null>(null)
const promptField = ref<HTMLElement | null>(null)
const referenceLoading = ref(false)
const previewOpen = ref(false)
const previewSrc = ref('')
const previewName = ref('')
const modelOptions = computed(() => {
  const providerNameCounts = new Map<string, number>()
  for (const { displayName } of providers.items) {
    providerNameCounts.set(displayName, (providerNameCounts.get(displayName) ?? 0) + 1)
  }
  const byId = new Map(providers.items.map((provider) => [provider.id, provider]))
  const configured = models.items.flatMap((model) => {
    if (!isImageStudioModel(model)) return []
    const provider = byId.get(model.providerId)
    if (!provider) return []
    const name = provider.displayName || provider.key
    const group = (providerNameCounts.get(name) ?? 0) > 1 ? `${name} · ${provider.key}` : name
    return [
      {
        value: model.id,
        label: model.displayName || model.modelId,
        group,
        providerKey: provider.key,
        modelId: model.modelId
      }
    ]
  })
  const accounts = chatGpt.items.flatMap((account) => {
    if (account.routingOnly) return []
    const group = `ChatGPT · ${chatGpt.displayLabel(account)}`
    return account.models.flatMap((model) => {
      if (
        !isSelectableChatGptModel(model) ||
        !isImageGenerationModel({ modelId: model.id, capabilities: {} })
      )
        return []
      return [
        {
          value: `${account.id}/${model.id}`,
          label: model.name || model.id,
          group,
          providerKey: account.id,
          modelId: model.id
        }
      ]
    })
  })
  return [...configured, ...accounts]
})
const modelMenu = computed(() =>
  modelOptions.value.length
    ? modelOptions.value
    : [
        {
          value: '__no-image-models__',
          label: t('imageStudio.noModels'),
          group: t('imageStudio.noModels'),
          disabled: true
        }
      ]
)
const selectedModel = computed(() =>
  modelOptions.value.find((model) => model.value === studio.model)
)
const supportsQuality = computed(() => isGptImageModel(selectedModel.value?.modelId ?? ''))
const qualityLabel = computed(() =>
  t(`imageStudio.qualities.${supportsQuality.value ? studio.quality : 'auto'}`)
)
const qualityIndex = computed(() => IMAGE_QUALITIES.indexOf(studio.quality))
const lastQualityIndex = IMAGE_QUALITIES.length - 1
const sourceUrl = computed(() =>
  studio.source ? `data:${studio.source.mimeType};base64,${studio.source.base64}` : ''
)
const pendingPrompt = ref('')
const pendingModel = ref('')
const readyToGenerate = computed(
  () =>
    !!selectedModel.value && !!studio.prompt.trim() && !studio.running && !referenceLoading.value
)

watch(
  [() => route.query.model, modelOptions],
  ([requested, options]) => {
    const preferred = options.find((option) => option.value === requested)
    if (preferred) {
      studio.model = preferred.value
      const query = { ...route.query }
      delete query.model
      void router.replace({ query })
    } else if (
      !options.some((option) => option.value === studio.model) &&
      !models.loading &&
      !providers.loading &&
      accountsReady.value
    ) {
      studio.model = ''
    }
  },
  { immediate: true }
)

async function scrollToLatest(): Promise<void> {
  await nextTick()
  const element = thread.value
  if (element) element.scrollTop = element.scrollHeight
}

watch(
  () => [mediaSessions.active.image, studio.galleryImages.length, studio.running, failedTurn.value],
  () => void scrollToLatest()
)

onMounted(() => {
  mediaSessions.ensure('image')
  void studio.loadLibrary().then(() => scrollToLatest())
  if (!models.items.length && !models.loading) void models.fetchList()
  if (!providers.items.length && !providers.loading) void providers.fetchList()
  void chatGpt
    .load()
    .catch(() => {})
    .finally(() => {
      accountsReady.value = true
    })
})

async function focusPrompt() {
  await nextTick()
  promptField.value?.querySelector('textarea')?.focus()
}

async function addReference(blob: Blob, name: string) {
  if (referenceLoading.value) return
  referenceLoading.value = true
  try {
    studio.source = await readReferenceImage(blob, name)
  } catch (error) {
    const key = (error as Error)?.message
    toast.error(
      t(
        key === 'models.imageUnsupportedType' || key === 'models.imageTooLarge'
          ? key
          : 'common.failed'
      )
    )
  } finally {
    referenceLoading.value = false
  }
}

function upload(event: Event) {
  const element = event.target as HTMLInputElement
  const file = element.files?.[0]
  if (file) void addReference(file, file.name)
  element.value = ''
}

function paste(event: ClipboardEvent) {
  const file = Array.from(event.clipboardData?.items ?? [])
    .find((item) => item.type.startsWith('image/'))
    ?.getAsFile()
  if (!file) return
  event.preventDefault()
  void addReference(file, file.name || 'reference.png')
}

async function preview(work: StudioImage) {
  try {
    previewSrc.value = await readImageDataUrl(work.image)
    previewName.value = imageDownloadName(work.modelId, work.createdAt, work.image.type)
    previewOpen.value = true
  } catch {
    toast.error(t('common.failed'))
  }
}

async function useAsReference(work: StudioImage) {
  await addReference(work.image, imageDownloadName(work.modelId, work.createdAt, work.image.type))
  await focusPrompt()
}

/** Same dialog as Home > Import project folder; the new project becomes the target. */
async function remove(work: StudioImage) {
  if (
    await askConfirm({ title: t('imageStudio.removeConfirm'), confirmLabel: t('common.delete') })
  ) {
    await studio.remove(work.id)
  }
}

function handlePromptKey(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  generate()
}

function setQuality(event: Event) {
  const index = (event.target as HTMLInputElement).valueAsNumber
  studio.quality = IMAGE_QUALITIES[index] ?? 'auto'
}

function generate() {
  const model = selectedModel.value
  if (!model || !readyToGenerate.value) return
  pendingPrompt.value = studio.prompt.trim()
  pendingModel.value = model.label
  void studio.run({
    providerKey: model.providerKey,
    modelId: model.modelId,
    prompt: studio.prompt.trim(),
    quality: supportsQuality.value ? studio.quality : undefined,
    sourceImage: studio.source
  })
}
</script>

<template>
  <div class="image-studio" data-testid="image-studio">
    <div class="image-studio__page">
      <header v-if="!props.embedded" class="image-studio__header">
        <div class="image-studio__title">
          <Image class="size-5" aria-hidden="true" />
          <h1>{{ t('imageStudio.title') }}</h1>
        </div>
      </header>

      <main ref="thread" class="image-studio__thread" data-testid="image-studio-thread">
        <div class="image-studio__stream">
          <p v-if="studio.libraryError" class="image-studio__error" role="alert">
            {{ t('imageStudio.libraryError') }}
          </p>
          <div v-if="studio.loadingLibrary" class="image-studio__progress" role="status">
            <LoaderCircle class="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            {{ t('common.loading') }}
          </div>
          <div v-else-if="!studio.running && !studio.galleryImages.length" class="image-studio__empty">
            <Images class="size-7" aria-hidden="true" />
            <p>{{ t('imageStudio.empty') }}</p>
          </div>

          <template v-for="work in threadImages" :key="work.id">
            <article
              v-if="work.prompt"
              class="image-studio__turn"
              data-message-role="user"
              data-testid="image-studio-user"
            >
              <p class="image-studio__role-label">
                <span class="image-studio__role-badge">{{ userName }}</span>
              </p>
              <div class="image-studio__bubble">
                <p class="image-studio__prompt-copy">{{ work.prompt }}</p>
              </div>
            </article>
            <StudioImageCard
              :work="work"
              :assistant-name="assistantName"
              @preview="preview(work)"
              @reference="useAsReference(work)"
              @remove="remove(work)"
            />
          </template>

          <template v-if="studio.running">
            <article
              class="image-studio__turn"
              data-message-role="user"
              data-testid="image-studio-user"
            >
              <p class="image-studio__role-label">
                <span class="image-studio__role-badge">{{ userName }}</span>
              </p>
              <div class="image-studio__bubble">
                <p class="image-studio__prompt-copy">{{ pendingPrompt || studio.prompt }}</p>
              </div>
            </article>
            <article class="image-studio__turn" data-message-role="assistant">
              <p class="image-studio__role-label">
                <span class="image-studio__role-badge">{{ assistantName }}</span>
              </p>
              <div
                class="image-pending"
                role="status"
                :aria-label="t('imageStudio.running')"
                data-testid="image-studio-pending"
              >
                <div class="image-pending__frame" aria-hidden="true">
                  <LoaderCircle class="size-5 animate-spin motion-reduce:animate-none" />
                  <span>{{ t('imageStudio.running') }}</span>
                </div>
                <p class="image-pending__model">{{ pendingModel || selectedModel?.label }}</p>
              </div>
            </article>
          </template>

          <template v-if="failedTurn">
            <article
              class="image-studio__turn"
              data-message-role="user"
              data-testid="image-studio-user"
            >
              <p class="image-studio__role-label">
                <span class="image-studio__role-badge">{{ userName }}</span>
              </p>
              <div class="image-studio__bubble">
                <p class="image-studio__prompt-copy">{{ failedTurn.prompt }}</p>
              </div>
            </article>
            <article
              class="image-studio__turn"
              data-message-role="assistant"
              data-testid="image-studio-failed"
            >
              <p class="image-studio__role-label">
                <span class="image-studio__role-badge">{{ assistantName }}</span>
              </p>
              <p class="image-studio__error" role="alert">{{ failedTurn.error }}</p>
              <p class="image-studio__failed-model">{{ failedTurn.modelId }}</p>
            </article>
          </template>
        </div>
      </main>

      <footer class="image-studio__dock">
        <form
          class="image-studio__composer"
          :aria-label="t('imageStudio.create')"
          @submit.prevent="generate"
          @paste="paste"
        >
          <p v-if="studio.error" class="image-studio__error" role="alert">{{ studio.error }}</p>
          <p v-else-if="studio.lastSavedPath" class="image-studio__saved">
            {{ t('mediaSidebar.saved', { path: studio.lastSavedPath }) }}
          </p>
          <div v-if="studio.source" class="image-studio__reference">
            <img :src="sourceUrl" alt="" />
            <span :title="studio.source.fileName">{{ studio.source.fileName }}</span>
            <button
              type="button"
              :aria-label="t('models.imageRemove')"
              @click="studio.source = undefined"
            >
              <X class="size-4" />
            </button>
          </div>
          <div class="image-studio__actions">
            <input
              ref="input"
              type="file"
              :accept="REFERENCE_MIME_TYPES.join(',')"
              hidden
              data-testid="image-studio-reference"
              @change="upload"
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              :loading="referenceLoading"
              :aria-label="t(studio.source ? 'models.imageReplace' : 'models.imageSelect')"
              :title="t(studio.source ? 'models.imageReplace' : 'models.imageSelect')"
              @click="input?.click()"
            >
              <Plus class="size-[18px]" />
            </Button>
            <div ref="promptField" class="image-studio__prompt">
              <Textarea
                v-model="studio.prompt"
                :aria-label="t('models.imagePrompt')"
                :placeholder="t('models.imagePromptPlaceholder')"
                :rows="1"
                :maxlength="8000"
                data-testid="image-studio-prompt"
                @keydown="handlePromptKey"
              />
            </div>
            <div class="image-studio__options">
              <ComposerModelPicker
                v-model:model="studio.model"
                :options="modelMenu"
                :show-thinking="false"
                ghost
                :aria-label="t('imageStudio.model')"
                test-id="image-studio-model"
                class="image-studio__model"
              />
              <!-- Strength only applies to GPT image models. Other models use
                   their provider's default, so the control stays hidden for them. -->
              <PopoverRoot v-if="supportsQuality">
                <PopoverTrigger as-child>
                  <Button
                    variant="ghost"
                    size="sm"
                    :aria-label="t('imageStudio.quality')"
                    :title="t('imageStudio.quality')"
                    class="image-studio__quality"
                  >
                    {{ qualityLabel }}
                    <ChevronDown class="size-3" aria-hidden="true" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  side="top"
                  align="end"
                  :side-offset="14"
                  style="z-index: 10"
                  :aria-label="t('imageStudio.quality')"
                >
                  <div class="image-studio__quality-panel">
                    <div class="image-studio__quality-title">
                      <span>{{ t('imageStudio.quality') }}</span>
                      <span>{{ qualityLabel }}</span>
                    </div>
                    <input
                      class="image-studio__quality-slider"
                      type="range"
                      min="0"
                      :max="lastQualityIndex"
                      :value="qualityIndex"
                      :aria-label="t('imageStudio.quality')"
                      :aria-valuetext="qualityLabel"
                      :style="{ '--quality-fill': `${(qualityIndex / lastQualityIndex) * 100}%` }"
                      @input="setQuality"
                    />
                  </div>
                </PopoverContent>
              </PopoverRoot>
            </div>
            <Button
              v-if="studio.running"
              type="button"
              variant="secondary"
              data-testid="image-studio-stop"
              :aria-label="t('imageStudio.stop')"
              :title="t('imageStudio.stop')"
              @click="studio.stop()"
            >
              <Square class="size-3.5 fill-current" />
            </Button>
            <Button
              type="submit"
              variant="primary"
              :loading="studio.running"
              :disabled="!readyToGenerate"
              :aria-label="t(studio.source ? 'models.imageEdit' : 'models.imageGenerate')"
              :title="t(studio.source ? 'models.imageEdit' : 'models.imageGenerate')"
              data-testid="image-studio-generate"
            >
              <ArrowUp class="size-4" />
            </Button>
          </div>
        </form>
      </footer>
    </div>
    <ChatImagePreview
      v-model:open="previewOpen"
      :src="previewSrc"
      :download-name="previewName"
      @update:open="
        (open) => {
          if (!open) previewSrc = ''
        }
      "
    />
  </div>
</template>

<style scoped>
.image-studio {
  height: 100%;
  overflow: hidden;
  background: var(--bg-workspace);
  color: var(--text-primary);
}
.image-studio__page {
  display: flex;
  flex-direction: column;
  height: 100%;
  position: relative;
}
.image-studio__header {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 15px;
  width: min(100%, 1500px);
  margin: 0 auto;
  padding: 24px clamp(20px, 4vw, 52px) 15px;
}
.image-studio__title {
  display: flex;
  align-items: center;
  gap: 10px;
}
.image-studio__title svg {
  color: var(--accent);
}
.image-studio__title h1 {
  margin: 0;
  font-size: 25px;
  font-weight: 650;
  letter-spacing: -0.025em;
}
.image-studio__thread {
  flex: 1;
  min-height: 0;
  overflow: auto;
  scrollbar-gutter: stable;
}
.image-studio__stream {
  width: min(100%, 860px);
  margin: 0 auto;
  padding: 20px clamp(16px, 4vw, 40px) 180px;
}
.image-studio__progress,
.image-studio__stream > .image-studio__error {
  padding-block: 0 8px;
}
.image-studio__turn {
  margin-bottom: 12px;
}
.image-studio__role-label {
  display: flex;
  align-items: center;
  margin: 0 0 6px;
  color: var(--text-tertiary);
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}
.image-studio__turn[data-message-role='user'] .image-studio__role-label {
  justify-content: flex-end;
  color: var(--accent);
}
.image-studio__role-badge {
  display: inline-flex;
  align-items: center;
  min-height: 21px;
  padding: 2px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--bg-surface-raised) 78%, transparent);
}
.image-studio__turn[data-message-role='user'] .image-studio__role-badge {
  background: var(--accent-tint);
  color: var(--accent);
}
.image-studio__bubble {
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
.image-studio__prompt-copy {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.image-studio__dock {
  position: absolute;
  z-index: 5;
  inset: auto 0 18px;
  padding-inline: clamp(16px, 5vw, 48px);
  pointer-events: none;
}
.image-studio__composer {
  display: grid;
  gap: 5px;
  max-width: 790px;
  margin: 0 auto;
  padding: 6px 8px;
  border: 1px solid var(--border-subtle);
  border-radius: 14px;
  background: var(--bg-surface-raised);
  box-shadow:
    0 8px 28px #19113926,
    var(--control-shadow);
  pointer-events: auto;
}
.image-studio__prompt {
  flex: 1;
  min-width: 0;
}
.image-studio__prompt :deep(textarea) {
  min-height: 32px;
  max-height: 118px;
  field-sizing: content;
  resize: none;
  border: 0;
  background: transparent;
  box-shadow: none;
  font-size: 14px;
}
.image-studio__actions {
  display: flex;
  align-items: center;
  gap: 4px;
}
.image-studio__options {
  display: flex;
  align-items: center;
  gap: 5px;
}
.image-studio__model {
  min-width: 132px;
  max-width: 240px;
}
.image-studio__quality[data-state='open'] {
  background: var(--bg-hover);
}
.image-studio__quality-panel {
  display: grid;
  gap: 12px;
  width: 210px;
  padding: 12px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-surface-raised);
  box-shadow: var(--shadow-popover);
}
.image-studio__quality-title {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--text-secondary);
}
.image-studio__quality-title > :last-child {
  color: var(--text-primary);
}
.image-studio__quality-slider {
  width: 100%;
  height: 16px;
  margin: 0;
  appearance: none;
  border-radius: 8px;
  background: linear-gradient(
    to right,
    var(--accent-solid) var(--quality-fill),
    var(--bg-hover) var(--quality-fill)
  );
  cursor: pointer;
}
.image-studio__quality-slider::-webkit-slider-thumb {
  width: 16px;
  height: 16px;
  appearance: none;
  border: 1px solid var(--control-border);
  border-radius: 50%;
  background: var(--bg-surface-raised);
  box-shadow: var(--shadow-sm);
}
.image-studio__quality-slider:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}
.image-studio__reference {
  display: flex;
  align-items: center;
  gap: 6px;
  justify-self: start;
  max-width: min(100%, 180px);
  margin-left: 8px;
  font-size: 12px;
}
.image-studio__reference img {
  width: 29px;
  height: 29px;
  object-fit: cover;
  border-radius: 5px;
}
.image-studio__reference span {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.image-studio__reference button {
  padding: 4px;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
}
.image-studio__reference button:hover {
  background: var(--bg-hover);
}
.image-studio__error {
  margin: 0;
  color: var(--error);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.image-studio__failed-model {
  margin: 4px 0 0;
  color: var(--text-tertiary);
  font-size: 11px;
}
.image-studio__saved {
  margin: 0;
  color: var(--text-tertiary);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.image-studio__progress {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-block: 9px 15px;
  color: var(--text-secondary);
  font-size: 13px;
}
.image-pending {
  overflow: hidden;
  width: fit-content;
  min-width: min(100%, 260px);
  max-width: min(100%, 440px);
  border: 1px solid var(--border-subtle);
  border-radius: var(--message-radius);
  background: var(--bg-surface);
}
.image-pending__frame {
  display: grid;
  place-items: center;
  align-content: center;
  gap: 8px;
  aspect-ratio: 4 / 3;
  background:
    linear-gradient(100deg, transparent 20%, var(--bg-hover) 50%, transparent 80%),
    var(--bg-surface-raised);
  background-size:
    220% 100%,
    auto;
  color: var(--text-tertiary);
  font-size: 12px;
  animation: image-pending-sheen 1.6s ease-in-out infinite;
}
.image-pending__model {
  overflow: hidden;
  margin: 8px 12px 10px;
  color: var(--text-tertiary);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
@keyframes image-pending-sheen {
  from {
    background-position:
      120% 0,
      0 0;
  }
  to {
    background-position:
      -120% 0,
      0 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .image-pending__frame {
    animation: none;
  }
}
.image-studio__empty {
  display: grid;
  min-height: 243px;
  place-content: center;
  justify-items: center;
  gap: 12px;
  color: var(--text-secondary);
  font-size: 13px;
}
@media (max-width: 640px) {
  .image-studio__actions {
    flex-wrap: wrap;
  }
  .image-studio__prompt {
    flex: 1 1 calc(100% - 45px);
  }
  .image-studio__options {
    flex: 1;
  }
  .image-studio__model {
    max-width: min(46vw, 200px);
  }
  .image-studio__header {
    padding-top: 14px;
    gap: 9px;
  }
}
</style>
