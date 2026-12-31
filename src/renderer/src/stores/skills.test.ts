// @vitest-environment jsdom
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { useSkillsStore } from './skills'

afterEach(() => vi.unstubAllGlobals())

function page(name: string, detailStatus: 'pending' | 'loaded') {
  return { items: [{ name, detailStatus }], total: 1, page: 1, pageSize: 50, fetchedAt: 1 }
}

it('displays the initial summary and ignores enrichment after a new query', async () => {
  setActivePinia(createPinia())
  let complete!: (result: ReturnType<typeof page>) => void
  const enrichment = new Promise<ReturnType<typeof page>>((resolve) => {
    complete = resolve
  })
  const searchRegistry = vi
    .fn()
    .mockResolvedValueOnce(page('pi-first', 'pending'))
    .mockReturnValueOnce(enrichment)
    .mockResolvedValueOnce(page('pi-second', 'loaded'))
  vi.stubGlobal('piSwitch', { on: vi.fn(), skills: { searchRegistry } })
  const store = useSkillsStore()
  const first = store.searchRegistry()
  await flushPromises()
  expect(searchRegistry.mock.calls[0][0].summaryOnly).toBe(true)
  expect(searchRegistry.mock.calls[1][0].summaryOnly).toBeUndefined()
  expect(store.registryPackages).toMatchObject([{ name: 'pi-first', detailStatus: 'pending' }])
  await store.searchRegistry({ query: 'second' })
  complete(page('pi-first', 'loaded'))
  await first
  expect(store.registryPackages).toMatchObject([{ name: 'pi-second', detailStatus: 'loaded' }])
  expect(store.registryLoading).toBe(false)
  expect(searchRegistry).toHaveBeenCalledTimes(3)
})
