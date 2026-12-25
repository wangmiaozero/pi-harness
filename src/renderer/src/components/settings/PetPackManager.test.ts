// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import { toast } from 'vue-sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PetPackSummary } from '@shared/ipc/api-types'
import type { AppErrorPayload } from '@shared/types/errors'
import PetPackManager from './PetPackManager.vue'

// Keep the real `createI18n`: importing `getErrorMessage` initializes `@renderer/i18n`.
vi.mock('vue-i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-i18n')>()),
  useI18n: () => ({ t: (key: string) => key })
}))
vi.mock('vue-sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

enableAutoUnmount(afterEach)

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

function pack(id: string, name: string, bundled: boolean): PetPackSummary {
  return {
    id,
    name,
    nameEn: name,
    author: 'Pi',
    version: '1.0.0',
    license: 'MIT',
    bundled,
    compatible: true,
    clipCount: 1,
    baseWidth: 1,
    baseHeight: 1,
    fps: 1
  }
}

const installed = () => [pack('bigfish', 'BigFish', true), pack('cat', 'Cat', false)]

/** Template `$t` returns message keys, like the stubbed `useI18n` above. */
const keyMessages = { mocks: { $t: (key: string) => key } }

function mountManager(modelValue = 'bigfish') {
  return mount(PetPackManager, { props: { modelValue }, global: keyMessages })
}

/** Bridge whose pet pack calls succeed unless a test overrides them. */
function stubPets(overrides: Record<string, unknown> = {}) {
  const pets = {
    list: vi.fn().mockResolvedValue(installed()),
    import: vi.fn().mockResolvedValue(null),
    remove: vi.fn().mockResolvedValue(undefined),
    setActive: vi.fn().mockResolvedValue(null),
    ...overrides
  }
  vi.stubGlobal('piSwitch', { pets })
  return pets
}

/** A failure as the preload bridge rejects it: a plain payload, not an `Error` instance. */
function bridgeFailure(message: string, userMessage?: string): AppErrorPayload {
  const payload: AppErrorPayload = {
    code: 'APP_ERROR',
    message,
    recoverable: true,
    details: { name: 'PetPackError' }
  }
  return userMessage === undefined ? payload : { ...payload, userMessage }
}

/** Plain text, so the shared runtime-error rules pass both messages through unchanged. */
const PAYLOAD_MESSAGE = 'The pet pack folder could not be read from disk'
const USER_MESSAGE = 'The pet pack could not be changed'

/** Every operation that reports a failure, and how to start it. */
interface Operation {
  /** Wording used in test titles. */
  name: string
  /** Bridge method that fails. */
  method: 'list' | 'setActive' | 'import' | 'remove'
  /** Arguments the failing bridge call receives. */
  args: unknown[]
  /** Selector of the control that starts the operation; omitted for the load on mount. */
  trigger?: string
  /** Pack selected before the operation; defaults to the bundled pack. */
  selected?: string
  /** Localized failure title passed to `toast.error`. */
  title: string
}

const operations: Operation[] = [
  { name: 'the pack list load', method: 'list', args: [], title: 'settings.petPackListFailed' },
  {
    name: 'a pack switch',
    method: 'setActive',
    args: ['cat'],
    trigger: '[data-pet-pack-option="cat"]',
    title: 'settings.petPackSwitchFailed'
  },
  {
    name: 'a ZIP import',
    method: 'import',
    args: ['zip'],
    trigger: '[data-testid="pet-import-zip"]',
    title: 'settings.petPackImportFailed'
  },
  {
    name: 'a directory import',
    method: 'import',
    args: ['directory'],
    trigger: '[data-testid="pet-import-folder"]',
    title: 'settings.petPackImportFailed'
  },
  {
    name: 'a pack removal',
    method: 'remove',
    args: ['cat'],
    trigger: '[data-testid="pet-remove-pack"]',
    selected: 'cat',
    title: 'settings.petPackRemoveFailed'
  }
]

/** Mount the manager and run `operation` while its bridge call rejects with `error`. */
async function rejectWith(operation: Operation, error: unknown): Promise<void> {
  const pets = stubPets({ [operation.method]: vi.fn().mockRejectedValue(error) })
  const wrapper = mountManager(operation.selected)
  await flushPromises()
  if (operation.trigger) {
    await wrapper.get(operation.trigger).trigger('click')
    await flushPromises()
  }
  expect(pets[operation.method]).toHaveBeenCalledExactlyOnceWith(...operation.args)
}

describe('PetPackManager', () => {
  it('keeps the saved pet without a placeholder when its pack is absent', async () => {
    const wrapper = mountManager()
    await flushPromises()
    expect(wrapper.find('[data-testid="pet-pack-missing"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('settings.marketPackMissing')
    expect(wrapper.find('[data-testid="pet-import-zip"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="pet-remove-pack"]').exists()).toBe(false)
    expect(wrapper.emitted('ready')?.at(-1)).toEqual([false])
    expect(wrapper.props('modelValue')).toBe('bigfish')
    // Without a bridge the manager stays a silent empty state.
    expect(toast.error).not.toHaveBeenCalled()
  })
  it('shows installed pets as selectable cards and switches the active pet', async () => {
    const setActive = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('piSwitch', {
      pets: {
        list: vi.fn().mockResolvedValue(installed()),
        setActive
      }
    })
    const wrapper = mountManager()
    await flushPromises()
    const cards = wrapper.findAll('[data-pet-pack-option]')
    expect(cards).toHaveLength(2)
    expect(wrapper.get('[data-pet-pack-option="bigfish"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.get('[data-pet-pack-option="bigfish"]').text()).toContain(
      'settings.petPackBundledBadge'
    )
    await wrapper.get('[data-pet-pack-option="cat"]').trigger('click')
    await flushPromises()
    expect(setActive).toHaveBeenCalledWith('cat')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['cat'])
    expect(wrapper.find('[data-testid="pet-remove-pack"]').exists()).toBe(true)
  })
  it('restores the previous pack in the parent binding and the UI when a switch fails', async () => {
    const setActive = vi.fn().mockRejectedValue(bridgeFailure(PAYLOAD_MESSAGE, USER_MESSAGE))
    stubPets({ setActive })
    const active = ref('cat')
    const Host = defineComponent({
      components: { PetPackManager },
      setup: () => ({ active }),
      template:
        '<div><PetPackManager v-model="active" /><p data-testid="active-pack">{{ active }}</p></div>'
    })
    const wrapper = mount(Host, { global: keyMessages })
    await flushPromises()
    expect(wrapper.get('[data-testid="active-pack"]').text()).toBe('cat')
    await wrapper.get('[data-pet-pack-option="bigfish"]').trigger('click')
    await flushPromises()
    expect(setActive).toHaveBeenCalledExactlyOnceWith('bigfish')
    expect(toast.error).toHaveBeenCalledTimes(1)
    const manager = wrapper.getComponent(PetPackManager)
    expect(manager.emitted('update:modelValue')).toEqual([['bigfish'], ['cat']])
    expect(wrapper.get('[data-testid="active-pack"]').text()).toBe('cat')
    expect(manager.get('[data-pet-pack-option="cat"]').attributes('aria-pressed')).toBe('true')
    expect(manager.get('[data-pet-pack-option="bigfish"]').attributes('aria-pressed')).toBe('false')
  })
  it.each([
    ['zip', 'pet-import-zip'],
    ['directory', 'pet-import-folder']
  ])('shows no failure when the %s import dialog is cancelled', async (kind, testId) => {
    const pets = stubPets()
    const wrapper = mountManager()
    await flushPromises()
    await wrapper.get(`[data-testid="${testId}"]`).trigger('click')
    await flushPromises()
    expect(pets.import).toHaveBeenCalledExactlyOnceWith(kind)
    expect(toast.error).not.toHaveBeenCalled()
  })
})

describe('PetPackManager failure reasons', () => {
  it.each(operations)('shows the user-facing reason when $name fails', async (operation) => {
    await rejectWith(operation, bridgeFailure(PAYLOAD_MESSAGE, USER_MESSAGE))
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(operation.title, {
      description: USER_MESSAGE
    })
  })
  it.each(operations)(
    'falls back to the shared message when $name fails without a user message',
    async (operation) => {
      await rejectWith(operation, bridgeFailure(PAYLOAD_MESSAGE))
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(operation.title, {
        description: PAYLOAD_MESSAGE
      })
    }
  )
  it.each(operations)(
    'falls back to the shared message when $name fails with a blank user message',
    async (operation) => {
      await rejectWith(operation, bridgeFailure(PAYLOAD_MESSAGE, ' \t '))
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(operation.title, {
        description: PAYLOAD_MESSAGE
      })
    }
  )
})
