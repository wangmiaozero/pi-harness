export type { ParsedSkillInvocation } from '@shared/skills/skill-invocation'
import type { ActiveMention } from './composer-mention'
export { findActiveMention as findActiveSkillMention } from './composer-mention'

export interface ResolvedSkillInvocation {
  name: string
  prompt: string
  runtimeText: string
}

export { parseSkillInvocation } from '@shared/skills/skill-invocation'

export function replaceSkillMention(
  text: string,
  mention: ActiveMention,
  skillName: string
): { text: string; cursor: number } {
  const suffix = text.slice(mention.end)
  const needsSpace = suffix.length > 0 && !/^\s/.test(suffix)
  const replacement = `@${skillName}${needsSpace ? ' ' : suffix ? '' : ' '}`
  return {
    text: `${text.slice(0, mention.start)}${replacement}${suffix}`,
    cursor: mention.start + replacement.length
  }
}

export function removeSkillMention(
  text: string,
  mention: ActiveMention
): { text: string; cursor: number } {
  const before = text.slice(0, mention.start).trimEnd()
  const after = text.slice(mention.end).trimStart()
  const separator = before && after ? ' ' : ''
  return {
    text: `${before}${separator}${after}`,
    cursor: before.length + separator.length
  }
}

export function resolveSkillMention(
  text: string,
  skillNames: readonly string[],
  excludedRanges: readonly { start: number; end: number }[] = []
): ResolvedSkillInvocation | null {
  const names = [...new Set(skillNames)].sort((a, b) => b.length - a.length)
  let selected: { name: string; index: number } | null = null
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const matches = text.matchAll(new RegExp(`(^|\\s)@${escaped}(?=\\s|$)`, 'g'))
    const match = [...matches].find((item) => {
      const start = item.index + item[1].length
      return !excludedRanges.some((range) => start >= range.start && start < range.end)
    })
    if (!match) continue
    const index = match.index + match[1].length
    if (!selected || index < selected.index) {
      selected = { name, index }
    }
  }
  if (!selected) return null

  const start = selected.index
  const end = start + selected.name.length + 1
  const before = text.slice(0, start).trimEnd()
  const after = text.slice(end).trimStart()
  const prompt = before && after ? `${before} ${after}` : before || after
  return {
    name: selected.name,
    prompt,
    runtimeText: prompt ? `/skill:${selected.name} ${prompt}` : `/skill:${selected.name}`
  }
}
