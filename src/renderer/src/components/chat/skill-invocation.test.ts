import { describe, expect, it } from 'vitest'
import { parseSkillInvocation } from './skill-invocation'

describe('skill invocation helpers', () => {
  it('parses native and expanded skill messages for compact rendering', () => {
    expect(parseSkillInvocation('/skill:apple-design review this')).toEqual({
      name: 'apple-design',
      prompt: 'review this'
    })
    expect(
      parseSkillInvocation(
        '<skill name="apple-design" location="/skills/apple-design/SKILL.md">\n' +
          'References are relative to /skills/apple-design.\n\n# Instructions\n</skill>\n\nreview this'
      )
    ).toEqual({ name: 'apple-design', prompt: 'review this' })
  })

  it('ignores prompts that do not invoke a skill', () => {
    expect(parseSkillInvocation('review this')).toBeNull()
    expect(parseSkillInvocation('/compact')).toBeNull()
  })
})
