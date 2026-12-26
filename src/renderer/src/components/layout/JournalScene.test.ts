// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { computed, nextTick, ref } from 'vue'
import { it, expect, vi } from 'vitest'
import { panoramaMotion } from '@renderer/utils/panorama'
import { saveJournal, journalOptions } from '@renderer/utils/journal'
import JournalScene from './JournalScene.vue'

it('suspends rotation when unfocused, escapes custom verses and cancels the timer on unmount', async () => {
  const packId = 'journal-test'
  const config = {
    title: '山',
    seal: '记',
    motto: '云',
    verses: ['春', '夏'].map((text) => ({ text, work: '四季', author: '诗人' }))
  }
  const focused = ref(true)
  const defaults = journalOptions(packId, config, 'summer').prefs
  const timed = {
    ...defaults,
    rotation: 'timer' as const,
    values: { seconds: 5 },
    visible: { boat: false }
  }
  vi.useFakeTimers()
  saveJournal(packId, timed)
  const wrapper = mount(JournalScene, {
    props: { packId, config, season: 'summer', visible: true, preview: false },
    global: {
      provide: {
        [panoramaMotion as symbol]: computed(() => ({ enabled: true, focused: focused.value }))
      }
    }
  })
  try {
    expect(wrapper.get('.poem').text()).toContain('春')
    focused.value = false
    await nextTick()
    await vi.advanceTimersByTimeAsync(5000)
    expect(wrapper.get('.poem').text()).toContain('春')
    focused.value = true
    await nextTick()
    await vi.advanceTimersByTimeAsync(5000)
    expect(wrapper.get('.poem').text()).toContain('夏')
    expect(wrapper.get('.inscription strong').text()).toBe('云')
    saveJournal(packId, {
      ...timed,
      rotation: 'custom',
      text: '<img src=x>',
      author: '我',
      work: '新诗',
      visible: { boat: false, author: true }
    })
    await nextTick()
    expect(wrapper.get('.poem').text()).toContain('<img src=x>')
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.get('small').text()).toBe('我 新诗')
    saveJournal(packId, timed)
    await nextTick()
    expect(vi.getTimerCount()).toBe(1)
  } finally {
    wrapper.unmount()
    saveJournal(packId)
    const pending = vi.getTimerCount()
    vi.useRealTimers()
    expect(pending).toBe(0)
  }
})
