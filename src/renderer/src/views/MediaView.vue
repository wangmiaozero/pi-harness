<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import MediaSidebar from '@renderer/components/media/MediaSidebar.vue'
import { useMediaOutput } from '@renderer/features/media-output/use-media-output'

const route = useRoute()
const output = useMediaOutput()
const kind = computed(() => (route.name === 'media-video' ? 'video' : 'prompt'))
</script>

<template>
  <div class="media-shell" data-testid="media-shell">
    <MediaSidebar
      v-model:scope="output.scope.value"
      v-model:project-root="output.projectRoot.value"
      :kind="kind"
    />
    <div class="media-content">
      <RouterView />
    </div>
  </div>
</template>

<style scoped>
.media-shell {
  display: flex;
  height: 100%;
  min-height: 0;
  background: var(--bg-workspace);
  color: var(--text-primary);
}
.media-content {
  display: flex;
  min-width: 0;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  overflow: hidden;
}
.media-content > :deep(*) {
  min-width: 0;
}
</style>
