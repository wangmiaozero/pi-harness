<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import {
  ArrowLeft,
  Brush,
  Download,
  ImagePlus,
  LoaderCircle,
  Maximize2,
  Plus,
  X
} from '@lucide/vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import { useImageStudio } from '@renderer/features/image-studio/store'
import { useImageModels } from '@renderer/features/image-studio/models'
import { imageVersionRoot, type StudioImage } from '@renderer/features/image-studio/library'
import { followImageGeneration } from '@renderer/features/image-studio/navigation'
import {
  imageDownloadName,
  readImageDataUrl,
  readReferenceImage
} from '@renderer/features/image-studio/image-files'
import {
  buildEditPrompt,
  editDisplayPrompt,
  renderMarkMask,
  type ImageMark
} from '@renderer/features/image-studio/markup'
import ImageComposer from '@renderer/features/image-studio/ImageComposer.vue'
import ImageMarks from '@renderer/features/image-studio/ImageMarks.vue'
import ImageMarkupDialog from '@renderer/features/image-studio/ImageMarkupDialog.vue'
import ChatImagePreview from '@renderer/components/chat/ChatImagePreview.vue'
import IconButton from '@renderer/components/ui/IconButton.vue'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const studio = useImageStudio()
const imageModels = useImageModels(() => !!route.params.id)

const libraryReady = ref(false)
const naturalSize = ref({ width: 0, height: 0 })
const marks = ref<ImageMark[]>([])
const markupOpen = ref(false)
const previewOpen = ref(false)
const previewSrc = ref('')
const urls = shallowRef(new Map<string, string>())

const id = computed(() => (typeof route.params.id === 'string' ? route.params.id : ''))
const current = computed(() => studio.images.find((work) => work.id === id.value) ?? null)
const missing = computed(() => !!id.value && libraryReady.value && !current.value)
const versions = computed(() => {
  const work = current.value
  if (!work) return []
  const root = imageVersionRoot(work)
  return studio.images
    .filter((item) => imageVersionRoot(item) === root)
    .sort((a, b) => a.createdAt - b.createdAt)
})
const pendingHere = computed(
  () => !!studio.pending && studio.pending.parentId === (id.value || null)
)
const currentUrl = computed(() => (current.value ? urls.value.get(current.value.id) : undefined))
const sizeReady = computed(() => naturalSize.value.width > 0 && naturalSize.value.height > 0)
const instruction = computed({
  get: () => (id.value ? studio.editPrompt : studio.prompt),
  set: (value: string) => {
    if (id.value) studio.editPrompt = value
    else studio.prompt = value
  }
})
const canSubmit = computed(() => {
  if (!imageModels.selected.value || imageModels.selected.value.disabled) return false
  if (!id.value) return !!studio.prompt.trim()
  return !!current.value && sizeReady.value && !!editDisplayPrompt(studio.editPrompt, marks.value)
})
const submitLabel = computed(() =>
  t(id.value || studio.source ? 'models.imageEdit' : 'models.imageGenerate')
)
const downloadName = computed(() =>
  current.value
    ? imageDownloadName(current.value.modelId, current.value.createdAt, current.value.image.type)
    : ''
)

watch(
  versions,
  (items) => {
    const next = new Map<string, string>()
    for (const work of items) {
      next.set(work.id, urls.value.get(work.id) ?? URL.createObjectURL(work.image))
    }
    for (const [key, url] of urls.value) if (!next.has(key)) URL.revokeObjectURL(url)
    urls.value = next
  },
  { immediate: true }
)

watch(id, () => {
  marks.value = []
  naturalSize.value = { width: 0, height: 0 }
})

onMounted(async () => {
  await studio.loadLibrary()
  libraryReady.value = true
})

onBeforeUnmount(() => {
  for (const url of urls.value.values()) URL.revokeObjectURL(url)
})

function recordSize(event: Event) {
  const image = event.target as HTMLImageElement
  naturalSize.value = { width: image.naturalWidth, height: image.naturalHeight }
}

function openMarkup() {
  if (current.value && sizeReady.value && !pendingHere.value) markupOpen.value = true
}

function backToGallery() {
  studio.section = 'library'
  void router.push({ name: 'images' })
}

function openVersion(work: StudioImage) {
  if (work.id !== id.value) void router.replace({ name: 'image-editor', params: { id: work.id } })
}

async function preview() {
  if (!current.value) return
  try {
    previewSrc.value = await readImageDataUrl(current.value.image)
    previewOpen.value = true
  } catch {
    toast.error(t('common.failed'))
  }
}

async function submit() {
  const model = imageModels.selected.value
  if (!model || !canSubmit.value) return
  const settings = imageModels.settings.value
  const work = current.value
  if (!id.value) {
    const prompt = studio.prompt.trim()
    const source = studio.source
    const request = studio.run(
      {
        providerKey: model.providerKey,
        modelId: model.modelId,
        prompt: imageModels.formatPrompt(prompt),
        ...settings,
        sourceImage: source
      },
      { modelLabel: model.label, displayPrompt: prompt }
    )
    const result = await followImageGeneration(router, request)
    if (result && studio.prompt.trim() === prompt) studio.prompt = ''
    if (result && studio.source === source) studio.source = undefined
    return
  }
  if (!work) return
  const editor = router.currentRoute.value
  const { width, height } = naturalSize.value
  const instructionText = studio.editPrompt.trim()
  const submitted = marks.value
  const useMask = imageModels.gptImage.value && submitted.length > 0
  let sourceImage
  try {
    sourceImage = await readReferenceImage(work.image, downloadName.value)
  } catch (error) {
    const key = (error as Error)?.message
    toast.error(
      t(
        key === 'models.imageUnsupportedType' || key === 'models.imageTooLarge'
          ? key
          : 'common.failed'
      )
    )
    return
  }
  if (router.currentRoute.value !== editor) return
  const request = studio.run(
    {
      providerKey: model.providerKey,
      modelId: model.modelId,
      prompt: imageModels.formatPrompt(
        buildEditPrompt(instructionText, submitted, width, height),
        submitted.length > 0
      ),
      ...settings,
      sourceImage,
      ...(useMask ? { maskImage: renderMarkMask(submitted, width, height) } : {})
    },
    {
      modelLabel: model.label,
      displayPrompt: editDisplayPrompt(instructionText, submitted),
      parent: { id: work.id, rootId: work.rootId }
    }
  )
  const result = await followImageGeneration(router, request)
  if (result && studio.editPrompt.trim() === instructionText) studio.editPrompt = ''
}
</script>

<template>
  <div class="image-editor" data-testid="image-editor">
    <header class="image-editor__header">
      <IconButton :label="t('imageStudio.backToImages')" @click="backToGallery">
        <ArrowLeft class="size-4" />
      </IconButton>
      <h1>{{ t('imageStudio.editor') }}</h1>
      <div class="image-editor__header-actions">
        <template v-if="current">
          <IconButton
            :label="t('imageStudio.markup')"
            :disabled="!sizeReady || pendingHere"
            data-testid="image-editor-markup"
            @click="openMarkup"
          >
            <Brush class="size-4" />
          </IconButton>
          <IconButton :label="t('models.imageResult')" @click="preview">
            <Maximize2 class="size-4" />
          </IconButton>
          <a
            v-if="currentUrl"
            :href="currentUrl"
            :download="downloadName"
            class="image-editor__link"
            :aria-label="t('models.imageDownload')"
            :title="t('models.imageDownload')"
          >
            <Download class="size-4" />
          </a>
        </template>
        <IconButton
          v-if="id"
          :label="t('imageStudio.newImage')"
          show-label
          data-testid="image-editor-new"
          @click="router.push({ name: 'image-editor' })"
        >
          <Plus class="size-3.5" />
        </IconButton>
      </div>
    </header>

    <div class="image-editor__body">
      <main class="image-editor__stage">
        <div v-if="missing" class="image-editor__empty" role="status">
          <ImagePlus class="size-7" aria-hidden="true" />
          <p>{{ t('imageStudio.missing') }}</p>
        </div>
        <div v-else-if="current" class="image-editor__canvas-wrap">
          <button
            type="button"
            class="image-editor__canvas"
            :disabled="pendingHere"
            :aria-label="t('imageStudio.markHint')"
            data-testid="image-editor-canvas"
            @click="openMarkup"
          >
            <img v-if="currentUrl" :src="currentUrl" :alt="current.prompt" @load="recordSize" />
            <ImageMarks
              v-if="sizeReady && marks.length"
              :marks="marks"
              :width="naturalSize.width"
              :height="naturalSize.height"
            />
            <span v-if="!pendingHere" class="image-editor__hint">
              <Brush class="size-3.5" aria-hidden="true" />
              {{ t('imageStudio.markHint') }}
            </span>
          </button>
          <div v-if="pendingHere" class="image-editor__busy" role="status" data-testid="image-editor-pending">
            <LoaderCircle class="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            <span>{{ t('imageStudio.running') }}</span>
          </div>
        </div>
        <div
          v-else-if="pendingHere"
          class="image-editor__placeholder"
          role="status"
          data-testid="image-editor-pending"
        >
          <LoaderCircle class="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          <span>{{ t('imageStudio.running') }}</span>
          <p :title="studio.pending?.prompt">{{ studio.pending?.prompt }}</p>
        </div>
        <div v-else-if="!id" class="image-editor__empty">
          <ImagePlus class="size-7" aria-hidden="true" />
          <p>{{ t('imageStudio.newPrompt') }}</p>
        </div>
      </main>

      <aside v-if="versions.length" class="image-editor__versions" :aria-label="t('imageStudio.versions')">
        <h2>{{ t('imageStudio.versions') }}</h2>
        <ol>
          <li v-for="(work, index) in versions" :key="work.id">
            <button
              type="button"
              :aria-current="work.id === id ? 'true' : undefined"
              :aria-label="t('imageStudio.version', { n: index + 1 })"
              :title="work.prompt"
              data-testid="image-editor-version"
              @click="openVersion(work)"
            >
              <img :src="urls.get(work.id)" alt="" />
              <span>{{ index + 1 }}</span>
            </button>
          </li>
          <li v-if="pendingHere" class="image-editor__version-pending" role="status">
            <LoaderCircle class="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          </li>
        </ol>
      </aside>
    </div>

    <footer class="image-editor__dock">
      <ImageComposer
        v-model:prompt="instruction"
        :models="imageModels"
        :can-submit="canSubmit"
        :submit-label="submitLabel"
        :allow-reference="!id"
        :placeholder="id ? t('imageStudio.editPlaceholder') : ''"
        @submit="submit"
      >
        <template v-if="current && marks.length" #attachments>
          <div class="image-editor__marks">
            <button
              type="button"
              class="image-editor__marks-chip"
              data-testid="image-editor-marks"
              @click="openMarkup"
            >
              <Brush class="size-3.5" aria-hidden="true" />
              {{ t('imageStudio.markCount', marks.length) }}
            </button>
            <button
              type="button"
              class="image-editor__marks-clear"
              :aria-label="t('imageStudio.clearMarks')"
              :title="t('imageStudio.clearMarks')"
              @click="marks = []"
            >
              <X class="size-3.5" />
            </button>
            <span v-if="!imageModels.gptImage.value" class="image-editor__marks-note">
              {{ t('imageStudio.maskUnsupported') }}
            </span>
          </div>
        </template>
      </ImageComposer>
    </footer>

    <ImageMarkupDialog
      v-if="current && currentUrl && sizeReady"
      v-model:open="markupOpen"
      :src="currentUrl"
      :width="naturalSize.width"
      :height="naturalSize.height"
      :marks="marks"
      :mask-supported="imageModels.gptImage.value"
      @apply="marks = $event"
    />
    <ChatImagePreview
      v-model:open="previewOpen"
      :src="previewSrc"
      :download-name="downloadName"
      @update:open="
        (open) => {
          if (!open) previewSrc = ''
        }
      "
    />
  </div>
</template>

<style scoped>
.image-editor {
  position: relative;
  display: grid;
  height: 100%;
  grid-template-rows: auto minmax(0, 1fr);
  overflow: hidden;
  background: var(--bg-workspace);
  color: var(--text-primary);
}
.image-editor__header {
  display: flex;
  align-items: center;
  gap: 10px;
  width: min(100%, 1500px);
  margin: 0 auto;
  padding: 20px clamp(20px, 4vw, 52px) 12px;
}
.image-editor__header h1 {
  margin: 0;
  font-size: 20px;
  font-weight: 650;
  letter-spacing: -0.02em;
}
.image-editor__header-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}
.image-editor__link {
  display: grid;
  width: 28px;
  height: 28px;
  place-items: center;
  border-radius: var(--radius-sm);
  color: var(--text-tertiary);
}
.image-editor__link:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.image-editor__body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 16px;
  width: min(100%, 1500px);
  min-height: 0;
  margin: 0 auto;
  padding: 0 clamp(20px, 4vw, 52px) 150px;
}
.image-editor__stage {
  display: grid;
  min-width: 0;
  min-height: 0;
  place-items: center;
}
.image-editor__canvas-wrap {
  position: relative;
  display: grid;
  max-width: 100%;
  max-height: 100%;
  min-height: 0;
}
.image-editor__canvas {
  position: relative;
  display: block;
  max-width: 100%;
  max-height: 100%;
  overflow: hidden;
  border-radius: var(--radius-lg, 12px);
  box-shadow: 0 10px 40px rgb(20 16 40 / 0.18);
  cursor: crosshair;
}
.image-editor__canvas:disabled {
  cursor: progress;
}
.image-editor__canvas img {
  display: block;
  max-width: 100%;
  max-height: calc(100vh - 290px);
  object-fit: contain;
}
.image-editor__hint {
  position: absolute;
  left: 50%;
  bottom: 12px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 11px;
  border-radius: 999px;
  background: rgb(15 15 20 / 0.62);
  color: #fff;
  font-size: 12px;
  white-space: nowrap;
  opacity: 0;
  transform: translateX(-50%);
  transition: opacity 160ms var(--ease-out);
  pointer-events: none;
}
.image-editor__canvas:is(:hover, :focus-visible) .image-editor__hint {
  opacity: 1;
}
.image-editor__busy {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 8px;
  border-radius: var(--radius-lg, 12px);
  background: rgb(15 15 20 / 0.45);
  color: #fff;
  font-size: 13px;
}
.image-editor__placeholder {
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 8px;
  width: min(100%, 560px);
  aspect-ratio: 1;
  max-height: calc(100vh - 290px);
  padding: 24px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg, 12px);
  background:
    linear-gradient(100deg, transparent 20%, var(--bg-hover) 50%, transparent 80%),
    var(--bg-surface-raised);
  background-size:
    220% 100%,
    auto;
  color: var(--text-tertiary);
  font-size: 13px;
  animation: image-editor-sheen 1.6s ease-in-out infinite;
}
.image-editor__placeholder p {
  display: -webkit-box;
  max-width: 100%;
  margin: 4px 0 0;
  overflow: hidden;
  color: var(--text-secondary);
  text-align: center;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}
@keyframes image-editor-sheen {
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
.image-editor__empty {
  display: grid;
  justify-items: center;
  gap: 12px;
  color: var(--text-secondary);
  font-size: 13px;
}
.image-editor__versions {
  display: flex;
  width: 92px;
  min-height: 0;
  flex-direction: column;
  gap: 8px;
}
.image-editor__versions h2 {
  margin: 0;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 600;
}
.image-editor__versions ol {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0 2px 2px;
  overflow: auto;
  list-style: none;
}
.image-editor__versions button {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 1;
  overflow: hidden;
  border: 2px solid transparent;
  border-radius: var(--radius-md);
  background: var(--bg-surface-raised);
}
.image-editor__versions button[aria-current='true'] {
  border-color: var(--accent);
}
.image-editor__versions img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.image-editor__versions button span {
  position: absolute;
  top: 4px;
  left: 4px;
  min-width: 18px;
  padding: 1px 5px;
  border-radius: 999px;
  background: rgb(15 15 20 / 0.62);
  color: #fff;
  font-size: 11px;
  font-weight: 600;
}
.image-editor__version-pending {
  display: grid;
  aspect-ratio: 1;
  place-items: center;
  border: 1px dashed var(--border-default);
  border-radius: var(--radius-md);
  color: var(--text-tertiary);
}
.image-editor__dock {
  position: absolute;
  z-index: 5;
  inset: auto 0 18px;
  padding-inline: clamp(16px, 5vw, 48px);
  pointer-events: none;
}
.image-editor__marks {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  margin-left: 6px;
}
.image-editor__marks-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 9px;
  border-radius: 999px;
  background: rgb(255 61 117 / 0.12);
  color: #e0245e;
  font-size: 12px;
  font-weight: 600;
}
.image-editor__marks-clear {
  padding: 4px;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
}
.image-editor__marks-clear:hover {
  background: var(--bg-hover);
}
.image-editor__marks-note {
  color: var(--text-tertiary);
  font-size: 11px;
}
@media (prefers-reduced-motion: reduce) {
  .image-editor__placeholder {
    animation: none;
  }
  .image-editor__hint {
    transition: none;
  }
}
@media (max-width: 760px) {
  .image-editor__body {
    grid-template-columns: 1fr;
    grid-template-rows: minmax(0, 1fr) auto;
  }
  .image-editor__versions {
    width: auto;
  }
  .image-editor__versions ol {
    grid-auto-flow: column;
    grid-auto-columns: 64px;
  }
}
</style>
