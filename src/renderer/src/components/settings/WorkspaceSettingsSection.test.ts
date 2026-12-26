// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { SETTINGS_DRAFT_KEY } from './draft-key'
import WorkspaceSettingsSection from './WorkspaceSettingsSection.vue'

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))

function mountSection() {
  const draft = ref({
    defaultToolPreset: 'default',
    defaultPermissionMode: 'auto',
    defaultAgentMode: 'agent',
    restoreTabs: true,
    autoOpenLastProject: true,
    smartCompaction: { enabled: false, ratio: 0.8, maxTokens: 256_000 },
    noProgressTimeoutMs: 1_800_000
  })
  const wrapper = mount(WorkspaceSettingsSection, {
    global: {
      provide: { [SETTINGS_DRAFT_KEY as symbol]: draft },
      mocks: { $t: (key: string) => key }
    }
  })
  return { wrapper, draft }
}

describe('WorkspaceSettingsSection', () => {
  it('edits the no-progress timeout in minutes and saves milliseconds', async () => {
    const { wrapper, draft } = mountSection()
    const input = wrapper.get('input[data-testid="no-progress-timeout-input"]')
    expect((input.element as HTMLInputElement).value).toBe('30')
    await input.setValue('45')
    expect(draft.value.noProgressTimeoutMs).toBe(2_700_000)
    wrapper.unmount()
  })

  it('clamps out-of-range minutes into the supported window', async () => {
    const { wrapper, draft } = mountSection()
    const input = wrapper.get('input[data-testid="no-progress-timeout-input"]')
    await input.setValue('0')
    expect(draft.value.noProgressTimeoutMs).toBe(60_000)
    await input.setValue('9999')
    expect(draft.value.noProgressTimeoutMs).toBe(86_400_000)
    wrapper.unmount()
  })

  it('keeps the exact upper boundary', async () => {
    const { wrapper, draft } = mountSection()
    const input = wrapper.get('input[data-testid="no-progress-timeout-input"]')
    await input.setValue('1440')
    expect(draft.value.noProgressTimeoutMs).toBe(86_400_000)
    wrapper.unmount()
  })

  it('keeps the typed digits when the field is cleared digit by digit', async () => {
    const { wrapper, draft } = mountSection()
    const input = wrapper.get('input[data-testid="no-progress-timeout-input"]')
    await input.setValue('45')
    expect(draft.value.noProgressTimeoutMs).toBe(2_700_000)
    await input.setValue('4')
    expect((input.element as HTMLInputElement).value).toBe('4')
    await input.setValue('')
    expect((input.element as HTMLInputElement).value).toBe('')
    expect(draft.value.noProgressTimeoutMs).toBe(240_000)
    await input.setValue('9')
    expect((input.element as HTMLInputElement).value).toBe('9')
    await input.setValue('90')
    expect((input.element as HTMLInputElement).value).toBe('90')
    expect(draft.value.noProgressTimeoutMs).toBe(5_400_000)
    wrapper.unmount()
  })

  it('shows the stored minutes again after blur from a fractional or empty field', async () => {
    const { wrapper, draft } = mountSection()
    const input = wrapper.get('input[data-testid="no-progress-timeout-input"]')
    await input.setValue('30.7')
    expect((input.element as HTMLInputElement).value).toBe('30.7')
    await input.trigger('blur')
    expect((input.element as HTMLInputElement).value).toBe('30')
    await input.setValue('')
    await input.trigger('blur')
    expect((input.element as HTMLInputElement).value).toBe('30')
    expect(draft.value.noProgressTimeoutMs).toBe(1_800_000)
    wrapper.unmount()
  })

  it('keeps the stored value when the field holds non-numeric text', async () => {
    const { wrapper, draft } = mountSection()
    const input = wrapper.get('input[data-testid="no-progress-timeout-input"]')
    await input.setValue('45')
    expect(draft.value.noProgressTimeoutMs).toBe(2_700_000)
    await input.setValue('abc')
    expect(draft.value.noProgressTimeoutMs).toBe(2_700_000)
    wrapper.unmount()
  })
})
