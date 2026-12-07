<script setup lang="ts">
import { onBeforeUnmount } from 'vue'
import { Download, ImagePlus, Trash2 } from '@lucide/vue'
import IconButton from '@renderer/components/ui/IconButton.vue'
import type { StudioImage } from './library'
import { imageDownloadName } from './image-files'

const props = defineProps<{ work: StudioImage; assistantName?: string }>()
const emit = defineEmits<{ preview: []; reference: []; remove: [] }>()
const url = URL.createObjectURL(props.work.image)
const filename = imageDownloadName(props.work.modelId, props.work.createdAt, props.work.image.type)
onBeforeUnmount(() => URL.revokeObjectURL(url))
</script>

<template>
  <article class="image-turn" data-message-role="assistant" data-testid="studio-image">
    <p v-if="assistantName" class="image-turn__role-label">
      <span class="image-turn__role-badge">{{ assistantName }}</span>
    </p>
    <div class="image-turn__reply">
      <button
        type="button"
        class="image-turn__preview"
        :aria-label="$t('models.imageResult')"
        @click="emit('preview')"
      >
        <img :src="url" :alt="work.prompt" loading="lazy" />
      </button>
      <div class="image-turn__actions">
        <span class="image-turn__model" :title="work.fallbackModelId ?? work.modelId">
          {{ work.fallbackModelId ?? work.modelId }}
        </span>
        <IconButton :label="$t('imageStudio.useAsReference')" @click="emit('reference')">
          <ImagePlus class="size-4" />
        </IconButton>
        <a
          :href="url"
          :download="filename"
          :aria-label="$t('models.imageDownload')"
          :title="$t('models.imageDownload')"
        >
          <Download class="size-4" />
        </a>
        <IconButton :label="$t('common.delete')" @click="emit('remove')">
          <Trash2 class="size-4" />
        </IconButton>
      </div>
    </div>
  </article>
</template>

<style scoped>
.image-turn {
  margin-bottom: 12px;
}
.image-turn__role-label {
  display: flex;
  align-items: center;
  margin: 0 0 6px;
  color: var(--text-tertiary);
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}
.image-turn__role-badge {
  display: inline-flex;
  align-items: center;
  min-height: 21px;
  padding: 2px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--bg-surface-raised) 78%, transparent);
}
.image-turn__reply {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: fit-content;
  max-width: min(100%, 520px);
}
.image-turn__preview {
  display: block;
  overflow: hidden;
  border: 1px solid var(--border-subtle);
  border-radius: var(--message-radius);
  background: var(--bg-surface-raised);
  cursor: zoom-in;
}
.image-turn__preview:hover img {
  transform: scale(1.01);
}
.image-turn__preview img {
  display: block;
  width: 100%;
  max-height: 420px;
  object-fit: contain;
  transition: transform 180ms var(--ease-out);
}
.image-turn__actions {
  display: flex;
  align-items: center;
  gap: 2px;
}
.image-turn__model {
  flex: 1;
  overflow: hidden;
  min-width: 0;
  color: var(--text-tertiary);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.image-turn__actions a {
  display: grid;
  width: 28px;
  height: 28px;
  flex-shrink: 0;
  place-items: center;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
}
.image-turn__actions a:hover {
  background: var(--bg-hover);
}
@media (prefers-reduced-motion: reduce) {
  .image-turn__preview img {
    transition: none;
  }
}
</style>
