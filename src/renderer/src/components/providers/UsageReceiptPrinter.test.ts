// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { i18n } from '@renderer/i18n'
import UsageReceiptPrinter, { type UsageReceipt } from './UsageReceiptPrinter.vue'

const receipt: UsageReceipt = {
  issued: '',
  range: '',
  provider: '',
  model: '',
  requests: '1',
  input: '12',
  output: '3',
  cacheRead: '0',
  cacheWrite: '0',
  unclassified: '',
  reasoning: '',
  unreported: '',
  tokens: '15',
  cost: '—',
  models: [],
  moreModels: false,
  providers: []
}

async function openPrinter() {
  const wrapper = mount(UsageReceiptPrinter, {
    props: { receipt },
    global: {
      plugins: [i18n],
      stubs: {
        Dialog: {
          template: '<div><slot name="toolbar" /><slot /><slot name="footer" /></div>'
        },
        PopoverPortal: { template: '<slot />' },
        PopoverContent: { template: '<section><slot /></section>' }
      }
    }
  })
  await flushPromises()
  return {
    wrapper,
    speaker: wrapper.get(`button[aria-label="${i18n.global.t('tokenUsage.printerSound')}"]`),
    picker: wrapper.get('[data-testid="receipt-sound-picker"]'),
    choices: wrapper.findAll('.sound-choice'),
    previews: wrapper.findAll('.sound-preview'),
    replay: wrapper.get(`button[aria-label="${i18n.global.t('tokenUsage.replay')}"]`),
    print: wrapper.findAll('button').find((b) => b.text() === i18n.global.t('tokenUsage.print'))!
  }
}

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(window, 'print').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

it('starts one sound per sheet, rewinds on replay and stops when closed', async () => {
  const { wrapper, replay, print } = await openPrinter()
  const audio = wrapper.get('audio').element
  expect(audio.play).toHaveBeenCalledTimes(1)
  audio.currentTime = 1
  await replay.trigger('click')
  await flushPromises()
  expect(audio.currentTime).toBe(0)
  expect(audio.play).toHaveBeenCalledTimes(2)
  await print.trigger('click')
  expect(audio.play).toHaveBeenCalledTimes(3)
  expect(window.print).toHaveBeenCalledOnce()
  wrapper.unmount()
  expect(audio.pause).toHaveBeenCalledOnce()
})

it('mutes immediately and remembers the choice across receipts', async () => {
  const first = await openPrinter()
  await first.speaker.trigger('click')
  expect(HTMLMediaElement.prototype.pause).toHaveBeenCalledOnce()
  first.wrapper.unmount()
  const next = await openPrinter()
  expect(next.speaker.attributes('aria-pressed')).toBe('false')
  await next.replay.trigger('click')
  await next.print.trigger('click')
  expect(window.print).toHaveBeenCalledOnce()
  expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce()
  await next.speaker.trigger('click')
  await next.replay.trigger('click')
  await flushPromises()
  expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2)
  next.wrapper.unmount()
})

it('still prints when audio playback is blocked', async () => {
  vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValue(new Error('Playback blocked'))
  const { wrapper, print } = await openPrinter()
  await print.trigger('click')
  await flushPromises()
  expect(window.print).toHaveBeenCalledOnce()
  wrapper.unmount()
})

it('previews one sound at a time and only remembers explicit choices', async () => {
  const { wrapper, choices, previews, picker, replay, print } = await openPrinter()
  const player = wrapper.get('audio')
  const original = player.attributes('src')
  expect(choices).toHaveLength(5)
  expect(previews).toHaveLength(5)
  await previews[1].trigger('click')
  const paper = player.attributes('src')
  expect(paper).not.toEqual(original)
  expect(picker.text()).toBe(choices[0].text())
  await previews[2].trigger('click')
  expect(player.attributes('src')).not.toEqual(paper)
  expect(previews[1].classes()).not.toContain('playing')
  expect(previews[2].classes()).toContain('playing')
  await previews[2].trigger('click')
  expect(HTMLMediaElement.prototype.pause).toHaveBeenCalledOnce()
  await replay.trigger('click')
  await flushPromises()
  expect(player.attributes('src')).toBe(original)
  await choices[1].trigger('click')
  await previews[3].trigger('click')
  await player.trigger('ended')
  expect(previews[3].classes()).not.toContain('playing')
  await print.trigger('click')
  expect(player.attributes('src')).toBe(paper)
  wrapper.unmount()

  const next = await openPrinter()
  expect(next.choices[1].attributes('aria-pressed')).toBe('true')
  expect(next.wrapper.get('audio').attributes('src')).toBe(paper)
  next.wrapper.unmount()
})

it('allows a manual preview while muted, keeping the mute and sound choices independent', async () => {
  localStorage.setItem('pi-harness.receipt-sound.v1', 'false')
  localStorage.setItem('pi-harness.receipt-sound-choice.v1', 'invalid')
  const first = await openPrinter()
  expect(first.picker.text()).toBe(first.choices[0].text())
  expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled()
  await first.previews[4].trigger('click')
  expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce()
  const choice = first.wrapper.get('audio').attributes('src')
  await first.choices[4].trigger('click')
  first.wrapper.unmount()
  const next = await openPrinter()
  expect(next.speaker.attributes('aria-pressed')).toBe('false')
  expect(next.picker.text()).toBe(next.choices[4].text())
  expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce()
  await next.speaker.trigger('click')
  await next.print.trigger('click')
  expect(next.wrapper.get('audio').attributes('src')).toBe(choice)
  expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2)
  next.wrapper.unmount()
})
