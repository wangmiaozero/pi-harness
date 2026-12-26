// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createI18n } from 'vue-i18n'
import { BRIEF_FLOW } from '@renderer/cinematic-flow-startup/config'
import { doorCouplets, festivalMessages } from '@renderer/i18n/festival'
import { zodiacForYear } from '@renderer/utils/spring-festival'
import NewYearStartup from './NewYearStartup.vue'

describe('New Year greetings', () => {
  it('covers the repeating zodiac cycle in every locale', () => {
    const signs = [
      'rat',
      'ox',
      'tiger',
      'rabbit',
      'dragon',
      'snake',
      'horse',
      'goat',
      'monkey',
      'rooster',
      'dog',
      'pig'
    ]
    for (const start of [2008, 2020, 2032]) {
      expect(signs.map((_, i) => zodiacForYear(start + i))).toEqual(signs)
    }
    for (const { zodiac } of Object.values(festivalMessages)) {
      expect(Object.keys(zodiac).sort()).toEqual([...signs].sort())
      expect(new Set(Object.values(zodiac)).size).toBe(12)
    }
  })

  it('pairs every greeting with two seven-character verses in both Chinese scripts', () => {
    for (const pair of doorCouplets) {
      for (const line of [pair.upper, pair.lower, ...pair.traditional]) {
        expect(line).toMatch(/^\p{Script=Han}{7}$/u)
      }
    }
    for (const { newYear, wishes } of Object.values(festivalMessages)) {
      expect(newYear.trim()).not.toBe('')
      expect(wishes).toHaveLength(doorCouplets.length)
      expect(new Set(wishes).size).toBe(wishes.length)
      expect(wishes.every((wish) => wish.trim())).toBe(true)
    }
  })

  it('uses only paired four-character greetings for every Chinese selection', () => {
    for (const locale of ['zh-CN', 'zh-TW'] as const) {
      for (const wish of festivalMessages[locale].wishes) {
        expect(wish).toMatch(/^\p{Script=Han}{4}，\p{Script=Han}{4}$/u)
      }
    }
  })
})

describe('New Year doors', () => {
  function render(ready: boolean, locale: keyof typeof festivalMessages = 'zh-CN') {
    const i18n = createI18n({
      legacy: false,
      locale,
      messages: { [locale]: { festival: festivalMessages[locale] } }
    })
    return mount(NewYearStartup, { props: { ready }, global: { plugins: [i18n] } })
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it.each([
    [2026, '马'],
    [2027, '羊'],
    [2028, '猴'],
    [2039, '羊']
  ] as const)('wishes the user a happy %i from January 1', (year, sign) => {
    vi.setSystemTime(new Date(year, 0, 1))
    const gate = render(true)
    expect(gate.get('.year-blessing').text()).toBe(`${year} 年 · 祝你${sign}年大吉`)
    expect(gate.get('.lantern').attributes('data-sign')).toBe(sign)
    expect(gate.attributes('style')).toContain(`/${zodiacForYear(year)}.webp`)
    gate.unmount()
  })

  it('keeps the greeting visible until the workspace is ready and finishes on animation end', async () => {
    const gate = render(false)
    expect(gate.emitted('initialized')).toHaveLength(1)
    expect(gate.get('h1').text()).toBe('新年快乐')
    const wish = gate.get('.greeting p').text()
    const index = festivalMessages['zh-CN'].wishes.indexOf(wish)
    expect(index).toBeGreaterThanOrEqual(0)
    expect(gate.get('.right .verse').text()).toBe(doorCouplets[index].upper)
    expect(gate.get('.left .verse').text()).toBe(doorCouplets[index].lower)
    await vi.advanceTimersByTimeAsync(BRIEF_FLOW.end)
    expect(gate.attributes('data-flow-stage')).toBe('greeting')
    await gate.setProps({ ready: true })
    expect(gate.attributes('data-flow-stage')).toBe('opening')
    expect(gate.emitted('finish')).toBeUndefined()
    await gate.get('.light').trigger('animationend')
    expect(gate.emitted('finish')).toHaveLength(1)
    gate.unmount()
  })

  it('shows the traditional greeting before opening even when already ready', async () => {
    const gate = render(true, 'zh-TW')
    expect(gate.get('h1').text()).toBe('新年快樂')
    const index = festivalMessages['zh-TW'].wishes.indexOf(gate.get('.greeting p').text())
    expect(gate.get('.right .verse').text()).toBe(doorCouplets[index].traditional[0])
    expect(gate.get('.left .verse').text()).toBe(doorCouplets[index].traditional[1])
    expect(gate.attributes('data-flow-stage')).toBe('greeting')
    await vi.advanceTimersByTimeAsync(BRIEF_FLOW.end)
    expect(gate.attributes('data-flow-stage')).toBe('opening')
    gate.unmount()
  })

  it.each(['Escape', 'Space', 'click'])(
    'allows %s to skip, then releases keys and timers',
    async (input) => {
      const gate = render(false, 'en-US')
      expect(gate.get('h1').text()).toBe('Happy New Year')
      expect(festivalMessages['en-US'].wishes).toContain(gate.get('.greeting p').text())
      if (input === 'click') await gate.trigger('click')
      else window.dispatchEvent(new KeyboardEvent('keydown', { key: input, code: input }))
      expect(gate.emitted('fallback')).toHaveLength(1)
      gate.unmount()
      const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })
      window.dispatchEvent(escape)
      expect(escape.defaultPrevented).toBe(false)
      expect(vi.getTimerCount()).toBe(0)
    }
  )

  it('skips the greeting when reduced motion is enabled', () => {
    vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: true }))
    const gate = render(true)
    expect(gate.emitted('fallback')).toHaveLength(1)
    expect(gate.emitted('initialized')).toBeUndefined()
    gate.unmount()
  })
})
