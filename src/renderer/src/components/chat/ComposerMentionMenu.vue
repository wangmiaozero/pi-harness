<script setup lang="ts">
import { AtSign, File, Folder } from '@lucide/vue'
import type { SkillInfo } from '@shared/ipc/api-types'
import type { MentionOption } from './useComposerMentions'

const props = defineProps<{
  groups: { group: string; options: MentionOption[] }[]
  query: string
  activeIndex: number
  loading: boolean
  failed: boolean
  noProject: boolean
  skillScope: (skill: SkillInfo) => string
}>()
defineEmits<{ select: [choice: MentionOption]; highlight: [index: number] }>()

const groupLabels: Record<string, string> = {
  project: 'workspace.mentionProject',
  recent: 'workspace.mentionRecent',
  git: 'workspace.mentionGit',
  sessions: 'workspace.mentionSessions',
  skills: 'workspace.mentionSkills'
}

function highlight(text: string) {
  const index = props.query ? text.toLowerCase().indexOf(props.query.toLowerCase()) : -1
  return index < 0
    ? [text, '', '']
    : [
        text.slice(0, index),
        text.slice(index, index + props.query.length),
        text.slice(index + props.query.length)
      ]
}
</script>

<template>
  <div
    id="composer-skill-listbox"
    data-testid="composer-skill-menu"
    role="listbox"
    :aria-label="$t('workspace.mentionProject')"
    class="fixed z-[125] max-h-[224px] overflow-y-auto overscroll-contain rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface-raised)]/95 p-1 shadow-[var(--shadow-popover)] backdrop-blur-xl"
    @mousedown.prevent
  >
    <div
      v-for="{ group, options } in groups"
      :key="group"
      role="group"
      :aria-label="$t(groupLabels[group])"
    >
      <div aria-hidden="true" class="px-2 py-1 text-[10.5px] text-[var(--text-tertiary)]">
        {{ $t(groupLabels[group]) }}
      </div>
      <button
        v-for="choice in options"
        :id="`composer-skill-${choice.index}`"
        :key="choice.id"
        :data-mention-kind="choice.kind"
        :data-mention-path="'path' in choice ? choice.path : undefined"
        :data-mention-session-id="choice.kind === 'session' ? choice.sessionId : undefined"
        :title="choice.title"
        type="button"
        role="option"
        tabindex="-1"
        :aria-selected="choice.index === activeIndex"
        class="flex h-9 w-full min-w-0 items-center gap-2 rounded-[var(--radius-xs)] px-2 text-left outline-none"
        :class="
          choice.index === activeIndex
            ? 'bg-[var(--accent-tint)] text-[var(--accent)]'
            : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
        "
        @mouseenter="$emit('highlight', choice.index)"
        @click="$emit('select', choice)"
      >
        <component
          :is="choice.kind === 'file' ? File : choice.kind === 'directory' ? Folder : AtSign"
          class="size-3.5 shrink-0"
          aria-hidden="true"
        />
        <span class="max-w-[52%] shrink-0 truncate text-[11.5px] font-medium">
          <template v-for="(part, index) in highlight(choice.name)" :key="index"
            ><strong v-if="index === 1 && part" class="text-[var(--accent)]">{{ part }}</strong
            ><template v-else>{{ part }}</template></template
          >
        </span>
        <span class="min-w-0 flex-1 truncate text-[10.5px] text-[var(--text-secondary)]">
          <template v-for="(part, index) in highlight(choice.description)" :key="index"
            ><strong v-if="index === 1 && part" class="text-[var(--accent)]">{{ part }}</strong
            ><template v-else>{{ part }}</template></template
          >
        </span>
        <span
          v-if="choice.kind === 'skill' && skillScope(choice.skill)"
          class="shrink-0 rounded bg-[var(--bg-hover)] px-1.5 py-0.5 text-[9px] text-[var(--text-tertiary)]"
          >{{ skillScope(choice.skill) }}</span
        >
      </button>
    </div>
    <p
      v-if="loading || failed || noProject || !groups.length"
      role="status"
      class="px-2.5 py-2 text-[11.5px] text-[var(--text-tertiary)]"
    >
      {{
        $t(
          loading
            ? 'common.loading'
            : failed
              ? 'workspace.mentionSearchFailed'
              : noProject
                ? 'workspace.mentionNoProject'
                : 'workspace.mentionNoResults'
        )
      }}
    </p>
  </div>
</template>
