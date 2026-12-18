import { mount } from '@vue/test-utils'
import { it, expect, vi } from 'vitest'
import { i18n } from '../i18n'
import { defaults, type BarEvent, type Panel } from '@shared/skydive'
import SkyPanel from './Panel.vue'

function mountPanel() {
  const request = vi.fn(async () => {})
  let deliver!: (event: BarEvent) => void
  vi.stubGlobal('skyBar', {
    request,
    subscribe(fn: typeof deliver) {
      deliver = fn
      return () => {}
    }
  })
  vi.stubGlobal('piSwitch', { agentSettings: { voice: { onEvent: () => () => {} } } })
  const wrapper = mount(SkyPanel, { global: { plugins: [i18n] } })
  const panel: Panel = {
    prefs: defaults,
    phase: 'open',
    paused: false,
    models: [],
    sources: [],
    source: '',
    mode: 'observe',
    coding: false,
    control: false,
    mic: 'unknown',
    screen: 'unknown',
    audit: [],
    chat: []
  }
  return {
    wrapper,
    request,
    panel,
    deliver,
    cleanup() {
      wrapper.unmount()
      vi.unstubAllGlobals()
    }
  }
}
it('explains control requirements and rechecks permission without opting the user into control', async () => {
  const { wrapper, request, panel, deliver, cleanup } = mountPanel()
  const locale = i18n.global.locale.value
  try {
    i18n.global.locale.value = 'zh-CN'
    const show = async (patch: Partial<Panel>) => {
      deliver({
        op: 'panel',
        panel: { ...panel, privacyApp: 'Electron', source: 'display:1', ...patch }
      })
      await wrapper.vm.$nextTick()
    }
    await show({ controlBlock: 'accessibility' })
    await wrapper.get('.title').trigger('click')
    const guide = wrapper.get('.guide')
    expect(guide.text()).toContain('系统设置 → 隐私与安全性 → 辅助功能')
    expect(guide.text()).toContain('Electron')
    expect(wrapper.findAll('option:disabled')).toHaveLength(2)
    await guide.get('.primary').trigger('click')
    expect(request).toHaveBeenCalledWith({ op: 'openPrivacy', target: 'accessibility' })
    await guide.get('button:last-child').trigger('click')
    expect(request).toHaveBeenCalledWith({ op: 'checkPermissions' })
    await show({ controlBlock: 'accessibility', combinedAccess: true })
    expect(wrapper.get('.guide').text()).toContain('设备控制和数据访问')
    await show({ control: true })
    expect(wrapper.find('.guide').exists()).toBe(false)
    expect(wrapper.findAll('option:disabled')).toHaveLength(0)
    expect(request).not.toHaveBeenCalledWith(expect.objectContaining({ op: 'policy' }))
    await show({ source: 'window:1', controlBlock: 'window' })
    expect(wrapper.get('.guide').text()).toContain('显示器')
    expect(wrapper.find('.guide button').exists()).toBe(false)
    await show({ source: '', issue: 'capture', screen: 'denied' })
    expect(wrapper.get('.guide').text()).toContain('屏幕录制')
    await wrapper.get('.guide .primary').trigger('click')
    expect(request).toHaveBeenLastCalledWith({ op: 'openPrivacy', target: 'screen' })
  } finally {
    i18n.global.locale.value = locale
    cleanup()
  }
})
it('sends multiline Markdown intact and formats both roles without formatting approvals', async () => {
  const { wrapper, request, panel, deliver, cleanup } = mountPanel()
  try {
    deliver({ op: 'panel', panel })
    await wrapper.get('.title').trigger('click')
    const field = wrapper.get('textarea')
    const source = [
      '## 说明',
      '',
      '- **重点**',
      '- `code`',
      '',
      '```ts',
      'const a = 2',
      '```'
    ].join('\n')
    await field.setValue(source)
    const preview = wrapper.get('[data-testid=sky-preview-toggle]')
    await preview.trigger('click')
    await vi.waitFor(() => expect(wrapper.get('.draft-preview h2').text()).toBe('说明'))
    await preview.trigger('click')
    expect((field.element as HTMLTextAreaElement).value).toBe(source)
    await field.trigger('keydown', { key: 'Enter', shiftKey: true })
    await field.trigger('keydown', { key: 'Enter', isComposing: true })
    expect(request).not.toHaveBeenCalledWith({ op: 'prompt', text: source })
    await field.trigger('keydown', { key: 'Enter' })
    expect(request).toHaveBeenCalledWith({ op: 'prompt', text: source })
    deliver({
      op: 'panel',
      panel: {
        ...panel,
        chat: [
          { role: 'user', text: source },
          {
            role: 'assistant',
            text: '**答复**\n\n|x|y|\n|---|---|\n|1|2|\n\n[unsafe](javascript:alert(1))'
          }
        ],
        preview: { action: 'type', id: '1', text: '**raw**', where: 'window' }
      }
    })
    await vi.waitFor(() => expect(wrapper.find('.user h2').text()).toBe('说明'))
    expect(wrapper.get('.user li strong').text()).toBe('重点')
    expect(wrapper.get('.user pre').text()).toContain('const a = 2')
    expect(wrapper.get('.assistant strong').text()).toBe('答复')
    expect(wrapper.findAll('.assistant td')).toHaveLength(2)
    expect(wrapper.find('a[href^="javascript:"]').exists()).toBe(false)
    expect(wrapper.get('.approval pre').text()).toBe('**raw**')
  } finally {
    cleanup()
  }
})
