import { computed, ref, watch, type Ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { SkillInfo } from '@shared/ipc/api-types'
import {
  projectReferenceId,
  type ProjectMentionResult,
  type ProjectReference,
  type FileMentionResult
} from '@shared/workspace/project-reference'
import { callApi, getApi } from '@renderer/composables/useApi'
import { recentProjectMentions, type ActiveMention } from './composer-mention'

export type MentionFilter = ProjectReference['kind'] | 'skill' | undefined
type MentionGroup = ProjectMentionResult['group'] | 'skills'

type MentionCandidate = {
  id: string
  name: string
  description: string
  title: string
} & (
  | { kind: 'skill'; skill: SkillInfo; group: 'skills' | 'recent' }
  | { kind: 'file' | 'directory'; path: string; group: FileMentionResult['group'] }
  | { kind: 'session'; sessionId: string; group: 'sessions' }
)

export type MentionOption = MentionCandidate & { index: number }

export function useComposerMentions(input: {
  open: Readonly<Ref<boolean>>
  mention: Ref<ActiveMention | null>
  filter: Ref<MentionFilter>
  cwd: () => string | null
  sessionId: () => string | null
  skills: () => SkillInfo[]
}) {
  const { t } = useI18n()
  const results = ref<ProjectMentionResult[]>([])
  const loading = ref(false)
  const failed = ref(false)
  const recentSkills = ref<string[]>([])
  const activeIndex = ref(0)
  watch(
    () =>
      [
        input.open.value,
        input.mention.value?.query,
        input.filter.value,
        input.cwd(),
        input.sessionId()
      ] as const,
    ([open, query, filter, cwd, sessionId], _, onCleanup) => {
      results.value = []
      failed.value = false
      loading.value = false
      recentSkills.value = []
      activeIndex.value = 0
      if (!open || query === undefined) return
      const recent = cwd ? recentProjectMentions(cwd) : []
      if (!query)
        recentSkills.value = recent.flatMap((entry) => (entry.kind === 'skill' ? [entry.name] : []))
      if (!cwd || filter === 'skill' || query.length > 512) return
      loading.value = true
      let current = true
      const timer = setTimeout(
        async () => {
          try {
            const candidates = await callApi(() =>
              getApi().workspace.searchMentions({
                cwd,
                ...(sessionId ? { sessionId } : {}),
                query,
                newSessionTitle: t('workspace.newSession'),
                ...(filter ? { kind: filter } : {}),
                ...(!query
                  ? {
                      recent: recent.filter(
                        (item): item is ProjectReference => item.kind !== 'skill'
                      )
                    }
                  : {})
              })
            )
            if (current) results.value = candidates
          } catch {
            if (current) failed.value = true
          } finally {
            if (current) loading.value = false
          }
        },
        query ? 120 : 0
      )
      onCleanup(() => {
        current = false
        clearTimeout(timer)
      })
    },
    { flush: 'sync' }
  )

  const groups = computed(() => {
    const filter = input.filter.value
    const availableSkills = filter === 'file' || filter === 'directory' ? [] : input.skills()
    const recent = new Set(recentSkills.value)
    const entries: MentionCandidate[] = []
    const groups: MentionGroup[] = ['recent', 'git', 'project', 'sessions', 'skills']
    for (const result of results.value) {
      if (result.kind === 'session') {
        entries.push({
          ...result,
          id: projectReferenceId(result),
          name: result.title,
          description: new Date(result.modified).toLocaleString()
        })
        continue
      }
      entries.push({
        ...result,
        id: projectReferenceId(result),
        name: result.path.split('/').at(-1)! + (result.kind === 'directory' ? '/' : ''),
        description: result.path.includes('/')
          ? result.path.slice(0, result.path.lastIndexOf('/') + 1)
          : './',
        title: result.path + (result.kind === 'directory' ? '/' : '')
      })
    }
    let index = 0
    return groups
      .map((group) => {
        const files = entries.filter((entry) => entry.group === group)
        const skills: MentionCandidate[] = []
        if (group === 'recent' || group === 'skills') {
          for (const skill of availableSkills) {
            if (group !== (recent.has(skill.name) ? 'recent' : 'skills')) continue
            skills.push({
              id: `skill:${skill.name}`,
              name: `@${skill.name}`,
              description: skill.description,
              title: skill.name,
              kind: 'skill',
              group,
              skill
            })
          }
        }
        return {
          group,
          options: [...files, ...skills].map((entry) => ({ ...entry, index: index++ }))
        }
      })
      .filter(({ options }) => options.length)
  })
  const options = computed(() => groups.value.flatMap((group) => group.options))
  const selected = computed(() => options.value[activeIndex.value] ?? null)
  return { groups, options, selected, activeIndex, loading, failed }
}
