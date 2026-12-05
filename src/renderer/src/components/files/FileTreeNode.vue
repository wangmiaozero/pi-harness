<script setup lang="ts">
import { computed, inject } from 'vue'
import { Check, ChevronDown, ChevronRight, Copy, File, Folder } from '@lucide/vue'
import type { FileTreeEntry } from '@shared/types/workspace'
import { FILE_TREE_API, type FileTreeApi } from './file-tree-api'

defineOptions({ name: 'FileTreeNode' })

const props = defineProps<{ entry: FileTreeEntry }>()
const tree = inject<FileTreeApi>(FILE_TREE_API)
if (!tree) throw new Error('FileTreeNode requires FileExplorer')

const expanded = computed(() => tree.isExpanded(props.entry.path))
const children = computed(() => tree.childrenOf(props.entry.path))
</script>

<template>
  <li>
    <div
      class="group/file flex items-center rounded-[var(--radius-sm)] hover:bg-[var(--bg-hover)] focus-within:bg-[var(--bg-hover)]"
      :class="{
        'bg-[var(--accent-tint)] text-[var(--text-primary)]': tree.isSelected?.(entry.path)
      }"
    >
      <button
        type="button"
        class="flex min-w-0 flex-1 items-center gap-1.5 rounded-[var(--radius-sm)] px-2 py-1 text-left text-[12px] text-[var(--text-secondary)] focus-visible:outline-none"
        :data-file-path="entry.path"
        :aria-current="tree.isSelected?.(entry.path) ? 'true' : undefined"
        :title="entry.path"
        @click="tree.openEntry(entry)"
      >
        <ChevronDown
          v-if="entry.isDirectory && expanded"
          class="size-3 shrink-0"
          :stroke-width="1.75"
        />
        <ChevronRight v-else-if="entry.isDirectory" class="size-3 shrink-0" :stroke-width="1.75" />
        <Folder v-if="entry.isDirectory" class="size-3.5 shrink-0" :stroke-width="1.75" />
        <File v-else class="size-3.5 shrink-0" :stroke-width="1.75" />
        <span class="truncate">{{ entry.name }}</span>
      </button>
      <button
        v-if="tree.copyPath"
        type="button"
        class="mr-1 hidden size-5 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] focus-visible:inline-flex focus-visible:shadow-[var(--focus-ring)] focus-visible:outline-none group-hover/file:inline-flex"
        :data-testid="`file-copy-path-${entry.path}`"
        :title="tree.isCopied?.(entry.path) ? tree.copiedLabel : tree.copyPathLabel"
        :aria-label="tree.isCopied?.(entry.path) ? tree.copiedLabel : tree.copyPathLabel"
        @click.stop="tree.copyPath(entry.path)"
      >
        <Check v-if="tree.isCopied?.(entry.path)" class="size-3" :stroke-width="2" />
        <Copy v-else class="size-3" :stroke-width="1.75" />
      </button>
    </div>
    <ul v-if="entry.isDirectory && expanded" class="ml-4">
      <FileTreeNode v-for="child in children" :key="child.path" :entry="child" />
    </ul>
  </li>
</template>
