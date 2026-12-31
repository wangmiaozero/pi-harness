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
const field = (placeholder: string) =>
  dialog().get<HTMLInputElement>(`input[placeholder="${i18n.global.t(placeholder)}"]`)
const providerKey = () => field('providers.keyPlaceholder')
const modelId = () => field('models.modelIdPlaceholder')
const displayName = () => field('models.displayNamePlaceholder')
const draft = () => [providerKey(), modelId(), displayName()].map((input) => input.element.value)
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
    name: key === 'b' ? 'b' : 'a',
    displayName: key === 'b' ? 'b' : 'a',
    defaultModelId: key === 'b' ? 'other' : sibling ? 'sibling' : 'old::id',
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
  const getActive = vi.fn(async () => ({ providerKey: key, modelId: 'old::id' }))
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
      getActive,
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
  await providerKey().setValue('c')
  await displayName().setValue('New')
  return { rename, update, list, model, providers, provider, getActive }
}

afterEach(() => {
  view.unmount()
  delete window.piSwitch
  vi.clearAllMocks()
})

it.each(['all', 'single'] as const)(
  'saves the original model after renaming its provider from %s',
  async (scope) => {
    const { rename, update } = await edit(scope)
    await save()
    expect(rename.mock.calls[0]?.[1]).not.toHaveProperty('defaultModelId')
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
  await providerKey().setValue('b')
  await providerKey().setValue('c')
  await modelId().setValue('sibling')
  expect(dialog().get('button[data-variant="primary"]').attributes('disabled')).toBeDefined()
  await modelId().setValue('other')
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

it.each([
  ['all', 'c'],
  ['single', 'c'],
  ['filtered', 'c'],
  ['all', 'all'],
  ['single', 'all'],
  ['filtered', 'all']
] as const)(
  'keeps the draft and scope after cancelling the second write from %s when renaming to %s',
  async (scope, key) => {
    const { rename, update } = await edit(scope)
    await providerKey().setValue(key)
    update.mockRejectedValueOnce({ code: 'CONFIG_CONFLICT' })
    await save()
    expect(useConfigConflict().state.open).toBe(true)
    resolveConflict('cancel')
    await flushPromises()
    expect(toast.success).not.toHaveBeenCalledWith(i18n.global.t('models.updated'))
    expect(dialog().get('[role="status"]').text()).toBe(
      i18n.global.t('models.providerRenamed', { key })
    )
    expect(draft()).toEqual([key, 'old::id', 'New'])
    if (scope === 'single') expect(view.get('[aria-current="page"]').text()).toContain(key)
    expect(view.findAll('[data-testid="model-action-cell"]')).toHaveLength(scope === 'all' ? 2 : 1)
    expect(view.find(`[title="${key}"]`).exists()).toBe(true)
    await save()
    expect(rename).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledTimes(2)
    expect(update).toHaveBeenLastCalledWith(
      `${key}::old::id`,
      expect.objectContaining({ providerId: key, displayName: 'New' }),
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
  expect(draft()).toEqual(['c', 'old::id', 'New'])
  await save()
  expect(rename).toHaveBeenCalledTimes(1)
  expect(update).toHaveBeenCalledWith('c::old::id', expect.objectContaining({ providerId: 'c' }), {
    overwrite: false
  })
})

it.each(['active provider', 'default model'] as const)(
  'blocks a retry when the rename did not migrate the %s',
  async (missing) => {
    const { rename, update, providers, provider, getActive } = await edit('single', true)
    const write = rename.getMockImplementation()!
    rename.mockImplementationOnce(async (from, form) => {
      await write(from, form)
      if (missing === 'active provider')
        getActive.mockResolvedValueOnce({ providerKey: 'a', modelId: 'old::id' })
      else providers.mockResolvedValueOnce([{ ...provider('c'), defaultModelId: 'old::id' }])
      throw new Error('Rename incomplete')
    })
    await save()
    await save()
    expect(update).not.toHaveBeenCalled()
    expect(rename).toHaveBeenCalledTimes(1)
    expect(dialog().get('[role="alert"]').text()).toBe(i18n.global.t('models.verifyChanges'))
    expect(draft()).toEqual(['c', 'old::id', 'New'])
  }
)

it.each(['saved', 'replaced', 'read failed', 'both ids'] as const)(
  'blocks a blind retry after a model error when the readback is %s',
  async (result) => {
    const { rename, update, list, model } = await edit('single')
    await modelId().setValue('next')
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
    expect(draft()).toEqual(['c', 'next', 'New'])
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
    expect(providerKey().element.value).toBe('c')
    await save()
    expect(rename).toHaveBeenCalledTimes(2)
    expect(update).toHaveBeenCalledTimes(1)
  }
)

it.each(['reload', 'failed'] as const)(
  'keeps the model edit after a second-step %s and a clean readback',
  async (result) => {
    const { rename, update } = await edit('single')
    await modelId().setValue('new::id')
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
    expect(draft()).toEqual(['c', 'new::id', 'New'])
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
  await providerKey().setValue(' ')
  await save()
  expect(toast.error).toHaveBeenCalledWith(i18n.global.t('providers.keyRequired'))
  expect(update).not.toHaveBeenCalled()
  await providerKey().setValue('a')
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
    await providerKey().setValue('b')
    await modelId().setValue('other')
    expect(dialog().get('button[data-variant="primary"]').attributes('disabled')).toBeDefined()
    await modelId().setValue('next')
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

it.each(['rename', 'readback'])(
  'uses the confirmed %s while another provider refresh is pending',
  async (step) => {
    const { providers, provider, update } = await edit('single')
    const pending = deferred<ReturnType<typeof provider>[]>()
    const renamed = [provider('c'), provider('b')]
    function overlapRefresh() {
      providers
        .mockImplementationOnce(async () => {
          void useProvidersStore().fetchList()
          return renamed
        })
        .mockReturnValueOnce(pending.promise)
    }
    if (step === 'readback') {
      update.mockImplementationOnce(async () => {
        overlapRefresh()
        throw new Error('Write failed')
      })
    } else overlapRefresh()
    await save()
    pending.resolve(renamed)
    await flushPromises()
    if (step === 'readback') await save()
    expect(update).toHaveBeenCalledTimes(step === 'readback' ? 2 : 1)
    expect(update).toHaveBeenLastCalledWith(
      'c::old::id',
      expect.objectContaining({ providerId: 'c' }),
      { overwrite: false }
    )
    expect(view.find('[role="dialog"]').exists()).toBe(false)
  }
)

it.each(['single', 'filtered'] as const)(
  'follows a confirmed rename after closing the editor from %s',
  async (scope) => {
    const { rename, update } = await edit(scope)
    const release = deferred<void>()
    const write = rename.getMockImplementation()!
    rename.mockImplementationOnce(async (...args) => {
      await release.promise
      return write(...args)
    })
    await save()
    await dialog().get('button[data-variant="ghost"]').trigger('click')
    release.resolve()
    await flushPromises()
    expect(update).not.toHaveBeenCalled()
    expect(view.find('[role="dialog"]').exists()).toBe(false)
    if (scope === 'single') expect(view.get('[aria-current="page"]').text()).toContain('c')
    expect(view.findAll('[data-testid="model-action-cell"]')).toHaveLength(1)
    expect(view.find('[title="c"]').exists()).toBe(true)
  }
)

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
  expect(providerKey().element.value).toBe('b')
  expect(modelId().element.value).toBe('other')
  expect(dialog().find('[role="alert"]').exists()).toBe(false)
  expect(update).not.toHaveBeenCalled()
})
