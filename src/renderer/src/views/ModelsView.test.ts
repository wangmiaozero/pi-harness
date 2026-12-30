// @vitest-environment jsdom
import { createPinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { toast } from 'vue-sonner'
import { resolveConflict, useConfigConflict } from '@renderer/composables/useConfigConflict'
import type { PiSwitchAPI } from '@shared/ipc/api-types'
import { i18n } from '@renderer/i18n'
import { useProvidersStore } from '@renderer/stores/providers'
import ProvidersView from './ProvidersView.vue'

vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }), useRouter: () => ({}) }))
vi.mock('vue-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

let view: VueWrapper
const dialog = () => view.get('[role="dialog"]')
const fields = () => dialog().findAll<HTMLInputElement>('input[type="text"]')
const save = async () => {
  await dialog().get('button[data-variant="primary"]').trigger('click')
  await flushPromises()
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

async function edit(scope: 'all' | 'single' | 'filtered', sibling = false) {
  const provider = (key: string) => ({
    id: key,
    key,
    name: key,
    displayName: key === 'c' ? 'a' : key,
    baseUrl: 'https://a.test',
    apiKey: { kind: 'env', envRef: '$MOCK_KEY' },
    enabled: true,
    protocol: key === 'b' ? 'anthropic-messages' : 'openai-completions',
    headers: {},
    modelCount: 1
  })
  const model = (providerId: string, modelId = 'old::id') => ({
    id: providerId + '::' + modelId,
    providerId,
    modelId,
    displayName: 'Old',
    protocol: 'openai-completions',
    enabled: true,
    contextWindow: 8192,
    maxOutputTokens: null,
    capabilities: {},
    updatedAt: 1,
    createdAt: 1,
    tools: true,
    vision: true,
    reasoning: false,
    streaming: true
  })
  let key = 'a'
  const list = vi.fn(async () => [
    model(key),
    ...(sibling ? [model(key, 'sibling')] : []),
    model('b', 'other')
  ])
  const providers = vi.fn(async () => [provider(key), provider('b')])
  const rename = vi.fn(async (_from: string, form: { key: string }) => {
    key = structuredClone(form).key
    return provider(key)
  })
  const update = vi.fn(async (id: string, form: { displayName: string }) => {
    if (id !== model(key).id) throw new Error('Model not found')
    return { ...model(key), ...form }
  })
  window.piSwitch = {
    providers: { list: providers, update: rename },
    models: {
      list,
      getActive: async () => ({}),
      update
    },
    accounts: { chatGpt: async () => [] },
    config: { conflictSnapshot: async () => ({}), reload: async () => ({}) }
  } as unknown as PiSwitchAPI
  view = mount(ProvidersView, {
    global: {
      plugins: [createPinia(), i18n],
      stubs: {
        Dialog: {
          props: ['open'],
          template: '<div v-if="open" role="dialog"><slot/><slot name="footer"/></div>'
        }
      }
    }
  })
  await flushPromises()
  const entry = scope === 'single' ? 'provider-manage-models' : 'provider-tab-models'
  await view.get(`[data-testid="${entry}"]`).trigger('click')
  await flushPromises()
  if (scope === 'filtered') {
    await view
      .findAll('button')
      .find((button) => button.text() === 'a')!
      .trigger('click')
  }
  await view
    .get(`[data-testid="model-action-cell"] [aria-label="${i18n.global.t('common.edit')}"]`)
    .trigger('click')
  await fields()[0]!.setValue('c')
  await fields()[2]!.setValue('New')
  return { rename, update, list, model, providers, provider }
}

afterEach(() => {
  view.unmount()
  delete window.piSwitch
  vi.clearAllMocks()
})

it.each(['all', 'single'] as const)(
  'saves the original model after renaming its provider from %s',
  async (scope) => {
    const { update } = await edit(scope)
    await save()
    expect(update).toHaveBeenCalledWith(
      'c::old::id',
      expect.objectContaining({ providerId: 'c', displayName: 'New' }),
      { overwrite: false }
    )
    expect(view.find('[role="dialog"]').exists()).toBe(false)
  }
)

it('checks siblings and inherits the original protocol when typing through another provider', async () => {
  const { rename, update } = await edit('all', true)
  await fields()[0]!.setValue('b')
  await fields()[0]!.setValue('c')
  await fields()[1]!.setValue('sibling')
  expect(dialog().get('button[data-variant="primary"]').attributes('disabled')).toBeDefined()
  await fields()[1]!.setValue('other')
  await save()
  expect(rename).toHaveBeenCalledWith('a', expect.objectContaining({ key: 'c' }), {
    overwrite: false
  })
  expect(update).toHaveBeenCalledWith(
    'c::old::id',
    expect.objectContaining({
      providerId: 'c',
      modelId: 'other',
      protocol: 'openai-completions'
    }),
    { overwrite: false }
  )
})

it.each(['all', 'single', 'filtered'] as const)(
  'keeps the draft and scope after cancelling the second write from %s',
  async (scope) => {
    const { rename, update } = await edit(scope)
    update.mockRejectedValueOnce({ code: 'CONFIG_CONFLICT' })
    await save()
    expect(useConfigConflict().state.open).toBe(true)
    resolveConflict('cancel')
    await flushPromises()
    expect(toast.success).not.toHaveBeenCalledWith(i18n.global.t('models.updated'))
    expect(dialog().get('[role="status"]').text()).toBe(
      i18n.global.t('models.providerRenamed', { key: 'c' })
    )
    expect(fields().map((f) => f.element.value)).toEqual(['c', 'old::id', 'New'])
    if (scope === 'single') expect(view.get('[aria-current="page"]').text()).toContain('c')
    expect(view.findAll('[data-testid="model-action-cell"]')).toHaveLength(scope === 'all' ? 2 : 1)
    expect(view.find('[title="c"]').exists()).toBe(true)
    await save()
    expect(rename).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledTimes(2)
    expect(update).toHaveBeenLastCalledWith(
      'c::old::id',
      expect.objectContaining({ providerId: 'c', displayName: 'New' }),
      { overwrite: false }
    )
    expect(view.find('[role="dialog"]').exists()).toBe(false)
  }
)

it('recovers a committed rename after a later error and retries only the model', async () => {
  const { rename, update } = await edit('single')
  const write = rename.getMockImplementation()!
  rename.mockImplementationOnce(async (from, form) => {
    await write(from, form)
    throw new Error('Provider response lost')
  })
  await save()
  expect(update).not.toHaveBeenCalled()
  expect(view.get('[aria-current="page"]').text()).toContain('c')
  expect(fields().map((field) => field.element.value)).toEqual(['c', 'old::id', 'New'])
  await save()
  expect(rename).toHaveBeenCalledTimes(1)
  expect(update).toHaveBeenCalledWith('c::old::id', expect.objectContaining({ providerId: 'c' }), {
    overwrite: false
  })
})

it.each(['saved', 'replaced', 'read failed', 'both ids'] as const)(
  'blocks a blind retry after a model error when the readback is %s',
  async (result) => {
    const { rename, update, list, model } = await edit('single')
    await fields()[1]!.setValue('next')
    update.mockImplementationOnce(async () => {
      const saved = { ...model('c', 'next'), displayName: 'New' }
      if (result === 'read failed') list.mockRejectedValueOnce(new Error('Read failed'))
      if (result === 'saved') list.mockResolvedValueOnce([saved])
      if (result === 'replaced')
        list.mockResolvedValueOnce([{ ...model('c'), contextWindow: 4096 }])
      if (result === 'both ids') list.mockResolvedValueOnce([model('c'), saved])
      throw new Error('Model response lost')
    })
    await save()
    expect(toast.success).not.toHaveBeenCalled()
    expect(dialog().get('[role="alert"]').text()).toBe(i18n.global.t('models.verifyChanges'))
    expect(fields().map((field) => field.element.value)).toEqual(['c', 'next', 'New'])
    expect(dialog().get('button[data-variant="primary"]').attributes('disabled')).toBeDefined()
    await save()
    expect(rename).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledTimes(1)
  }
)

it.each(['cancel', 'reload', 'failed'] as const)(
  'stops on a first-step %s and permits retry when nothing changed',
  async (result) => {
    const { rename, update } = await edit('single')
    rename.mockRejectedValueOnce(
      result === 'failed' ? new Error('Write failed') : { code: 'CONFIG_CONFLICT' }
    )
    await save()
    if (result !== 'failed') {
      expect(useConfigConflict().state.open).toBe(true)
      resolveConflict(result)
      await flushPromises()
    }
    expect(update).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalledWith('reload-requested')
    expect(view.get('[aria-current="page"]').text()).toBe('a')
    expect(fields()[0]!.element.value).toBe('c')
    await save()
    expect(rename).toHaveBeenCalledTimes(2)
    expect(update).toHaveBeenCalledTimes(1)
  }
)

it.each(['reload', 'failed'] as const)(
  'keeps the model edit after a second-step %s and a clean readback',
  async (result) => {
    const { rename, update } = await edit('single')
    await fields()[1]!.setValue('new::id')
    update.mockRejectedValueOnce(
      result === 'failed' ? new Error('Write failed') : { code: 'CONFIG_CONFLICT' }
    )
    await save()
    if (result === 'reload') {
      expect(useConfigConflict().state.open).toBe(true)
      resolveConflict('reload')
      await flushPromises()
    }
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalledWith('reload-requested')
    expect(fields().map((f) => f.element.value)).toEqual(['c', 'new::id', 'New'])
    await save()
    expect(rename).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledTimes(2)
    expect(update).toHaveBeenLastCalledWith(
      'c::old::id',
      expect.objectContaining({ modelId: 'new::id' }),
      { overwrite: false }
    )
  }
)

it.each(['both', 'different endpoint', 'failed read'] as const)(
  'never converts a failed rename to a move when readback shows %s',
  async (result) => {
    const { rename, update, providers, provider, list, model } = await edit('single')
    rename.mockRejectedValueOnce(new Error('Rename failed'))
    if (result === 'both') providers.mockResolvedValueOnce([provider('a'), provider('c')])
    if (result === 'different endpoint')
      providers.mockResolvedValueOnce([{ ...provider('c'), baseUrl: 'https://unrelated.test' }])
    if (result === 'failed read') providers.mockRejectedValueOnce(new Error('Read failed'))
    list.mockResolvedValueOnce([model('c')])
    await save()
    expect(dialog().get('[role="alert"]').text()).toBe(i18n.global.t('models.verifyChanges'))
    await save()
    expect(rename).toHaveBeenCalledTimes(1)
    expect(update).not.toHaveBeenCalled()
  }
)

it('rejects an empty provider and supports editing without renaming', async () => {
  const { rename, update } = await edit('all')
  await fields()[0]!.setValue(' ')
  await save()
  expect(toast.error).toHaveBeenCalledWith(i18n.global.t('providers.keyRequired'))
  expect(update).not.toHaveBeenCalled()
  await fields()[0]!.setValue('a')
  await save()
  expect(rename).not.toHaveBeenCalled()
  expect(update).toHaveBeenCalledWith('a::old::id', expect.objectContaining({ providerId: 'a' }), {
    overwrite: false
  })
})

it.each([false, true])(
  'uses the existing move operation and respects last-model protection (sibling %s)',
  async (sibling) => {
    const { rename, update } = await edit('all', sibling)
    if (!sibling) update.mockRejectedValueOnce(new Error('Provider must keep at least one model'))
    await fields()[0]!.setValue('b')
    await fields()[1]!.setValue('other')
    expect(dialog().get('button[data-variant="primary"]').attributes('disabled')).toBeDefined()
    await fields()[1]!.setValue('next')
    await save()
    expect(rename).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledWith(
      'a::old::id',
      expect.objectContaining({ providerId: 'b', protocol: 'anthropic-messages' }),
      { overwrite: false }
    )
    expect(view.find('[role="dialog"]').exists()).toBe(!sibling)
  }
)

it('saves against the confirmed rename while another provider refresh is pending', async () => {
  const { providers, provider, update } = await edit('single')
  const pending = deferred<ReturnType<typeof provider>[]>()
  providers
    .mockImplementationOnce(async () => {
      void useProvidersStore().fetchList()
      return [provider('c'), provider('b')]
    })
    .mockReturnValueOnce(pending.promise)
  await save()
  pending.resolve([provider('c'), provider('b')])
  await flushPromises()
  expect(update).toHaveBeenCalledWith('c::old::id', expect.objectContaining({ providerId: 'c' }), {
    overwrite: false
  })
  expect(view.find('[role="dialog"]').exists()).toBe(false)
})

it('does not apply a pending rename to a newly opened model', async () => {
  const { rename, update, provider } = await edit('all')
  const pending = deferred<ReturnType<typeof provider>>()
  rename.mockReturnValueOnce(pending.promise)
  await save()
  await dialog().get('button[data-variant="ghost"]').trigger('click')
  await view
    .findAll(`[data-testid="model-action-cell"] [aria-label="${i18n.global.t('common.edit')}"]`)[1]!
    .trigger('click')
  pending.resolve(provider('c'))
  await flushPromises()
  expect(fields()[0]!.element.value).toBe('b')
  expect(fields()[1]!.element.value).toBe('other')
  expect(dialog().find('[role="alert"]').exists()).toBe(false)
  expect(update).not.toHaveBeenCalled()
})

it('checks its own readback when a later provider refresh is still pending', async () => {
  const { providers, provider, update } = await edit('single')
  const pending = deferred<ReturnType<typeof provider>[]>()
  update.mockImplementationOnce(async () => {
    providers
      .mockImplementationOnce(async () => {
        void useProvidersStore().fetchList()
        return [provider('c'), provider('b')]
      })
      .mockReturnValueOnce(pending.promise)
    throw new Error('Write failed')
  })
  await save()
  pending.resolve([provider('c'), provider('b')])
  await flushPromises()
  await save()
  expect(update).toHaveBeenCalledTimes(2)
  expect(view.find('[role="dialog"]').exists()).toBe(false)
})
