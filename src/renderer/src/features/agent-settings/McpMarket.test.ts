// @vitest-environment jsdom
import { flushPromises, mount, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, reactive } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '@renderer/i18n'
import { MCP_CATALOG, type McpCatalogEntry } from '@shared/capabilities/mcp-catalog'
import type { McpInventory, McpMarketResult } from '@shared/agent-settings/schema'
import McpMarket from './McpMarket.vue'

const mocks = vi.hoisted(() => ({
  market: vi.fn<(input: { query: string; cursor?: string }) => Promise<McpMarketResult>>(),
  install: vi.fn(),
  pickDirectory: vi.fn()
}))
vi.mock('@renderer/composables/useApi', () => ({
  getApi: () => ({
    agentSettings: { mcp: { market: mocks.market, install: mocks.install } },
    workspace: { pickDirectory: mocks.pickDirectory }
  })
}))

const inventory: McpInventory = { path: '/fixture/mcp.json', revision: 'a'.repeat(64), entries: [] }
const builtin = (id: string) => MCP_CATALOG.find((entry) => entry.template.id === id)!
const cardId = (entry: McpCatalogEntry) => `mcp-market-${entry.template.id}`
const builtinCardIds = (category = 'all') =>
  MCP_CATALOG.filter((entry) => category === 'all' || entry.category === category).map(cardId)
/** Mirrors the registry entries built by the main-process market service. */
function remote(
  id: string,
  name: string,
  description = `${name} from the registry.`
): McpCatalogEntry {
  return {
    capability: {
      id,
      type: 'mcp',
      name,
      description,
      source: 'marketplace',
      integration: 'native-pi'
    },
    category: 'devtools',
    template: {
      id,
      type: 'http',
      url: `https://${id}.example.com/mcp`,
      enabled: false,
      exposure: 'codemode',
      description
    },
    notes: 'Review service authorization before enabling.'
  }
}
const prime = (summary?: string) => remote('registry-memory-prime', 'Memory Prime', summary),
  memoryCards = ['mcp-market-memory', 'mcp-market-registry-memory-prime'],
  alphaOne = remote('registry-alpha-one', 'Alpha One'),
  alphaTwo = remote('registry-alpha-two', 'Alpha Two'),
  alphaCache = remote('registry-alpha-cache', 'Alpha Cache'),
  betaOne = remote('registry-beta-one', 'Beta One'),
  betaTwo = remote('registry-beta-two', 'Beta Two'),
  /** A remote entry that matches the newer query: it only shows up if a stale page is written. */
  betaStale = remote('registry-beta-stale', 'Beta Stale'),
  zen = remote('registry-zen', 'Zen Server'),
  zeta = remote('registry-zeta', 'Zeta Server'),
  yoga = remote('registry-yoga', 'Yoga Server')
const loadError = 'Could not load the registry. Try again.'
const installError = 'Could not add the server. Reload My servers and try again.'
const offlineHint = 'The registry is unavailable. The included catalog is ready to use.'
const loading = ['Searching the official registry…']
const offlinePage: McpMarketResult = { entries: [], offline: true }
/** The inventory the main process returns after saving catalog templates, one entry per id. */
function added(...ids: string[]): McpInventory {
  return {
    ...inventory,
    revision: 'b'.repeat(64),
    entries: ids.map((id) => {
      const template = builtin(id).template
      return {
        ...template,
        source: 'official',
        override: false,
        capability: {
          id: `mcp-global-${id}`,
          type: 'mcp',
          name: id,
          source: 'marketplace',
          installed: true,
          enabled: true,
          health: 'healthy',
          installPath: null,
          installedVersion: null,
          lastModified: null,
          updateAvailable: false,
          status: 'installed'
        },
        command: template.command ?? '',
        args: template.args ?? [],
        url: template.url ?? '',
        description: template.description ?? '',
        env: template.env ?? {},
        headers: template.headers ?? {},
        protectedFields: false
      }
    })
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}
function mountMarket() {
  const state = reactive({ inventory })
  // The parent replaces its inventory with the emitted result, like McpSettings does.
  const Host = defineComponent({
    setup: () => () =>
      h(McpMarket, {
        inventory: state.inventory,
        onInstalled: (value: McpInventory) => {
          state.inventory = value
        }
      })
  })
  return mount(Host, { global: { plugins: [i18n] } })
}
const originalLocale = i18n.global.locale.value
let wrapper: VueWrapper | undefined
beforeEach(() => {
  i18n.global.locale.value = 'en-US'
  mocks.market.mockReset().mockResolvedValue({ entries: [], offline: false })
  mocks.install.mockReset().mockResolvedValue(structuredClone(inventory))
  mocks.pickDirectory.mockReset().mockResolvedValue(undefined)
  wrapper = mountMarket()
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  i18n.global.locale.value = originalLocale
})

const cards = () => wrapper!.findAll('[data-testid^="mcp-market-"]')
const cardIds = () => cards().map((card) => card.attributes('data-testid'))
const input = () => wrapper!.get('form input')
const alerts = () => wrapper!.findAll('[role="alert"]').map((item) => item.text())
const statuses = () => wrapper!.findAll('[role="status"]').map((item) => item.text())
const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]')
const dialogAlert = () => dialog()?.querySelector('[role="alert"]')?.textContent
function button(scope: { findAll(selector: string): DOMWrapper<Element>[] }, text: string) {
  const found = scope.findAll('button').find((item) => item.text() === text)
  if (!found) throw new Error(`Button missing: ${text}`)
  return found
}
const findButton = (text: string) => wrapper!.findAll('button').find((item) => item.text() === text)
const submitButton = () => button(wrapper!, 'Search official registry')
const loadMore = () => findButton(i18n.global.t('mcpMarket.loadMore'))
const disabled = (item: { attributes(name: string): string | undefined } | undefined) =>
  item?.attributes('disabled') !== undefined
async function type(text: string) {
  await input().setValue(text)
}
/** Settles a superseded request from the outside; the component must ignore the outcome. */
async function settleStale(
  request: ReturnType<typeof deferred<McpMarketResult>>,
  how: string,
  page: McpMarketResult = { entries: [betaStale], nextCursor: 'cb', offline: false }
) {
  if (how === 'resolves') request.resolve(page)
  else request.reject(new Error('bridge down'))
  await flushPromises()
}
async function submit() {
  await wrapper!.get('form').trigger('submit')
  await flushPromises()
}
async function clickLoadMore() {
  await button(wrapper!, 'Load more').trigger('click')
  await flushPromises()
}
/** The review dialog is portalled, so its buttons are looked up in the document body. */
function dialogButton(text: string) {
  const found = [...dialog()!.querySelectorAll('button')].find(
    (item) => item.textContent?.trim() === text
  )
  if (!found) throw new Error(`Dialog button missing: ${text}`)
  return found
}
const clickDialogButton = (text: string) => dialogButton(text).click()

describe('MCP market builtin catalog', () => {
  it('shows the 15 built-in servers and filters them by category without a registry request', async () => {
    expect(MCP_CATALOG).toHaveLength(15)
    expect(cardIds()).toEqual(builtinCardIds())
    await button(wrapper!, 'Documentation').trigger('click')
    expect(cardIds()).toEqual(builtinCardIds('docs'))
    await button(wrapper!, 'Developer tools').trigger('click')
    expect(cardIds()).toEqual(builtinCardIds('devtools'))
    expect(mocks.market).not.toHaveBeenCalled()
    expect(loadMore()).toBeUndefined()
  })

  it.each(['offline', 'online without matches'] as const)(
    'keeps Chinese description matches for a query that returns %s and restores each category when cleared',
    async (shape) => {
      i18n.global.locale.value = 'zh-CN'
      mocks.market.mockResolvedValue({
        entries: [],
        offline: shape === 'offline'
      })
      await type('知识图谱')
      await submit()
      expect(mocks.market).toHaveBeenCalledWith({ query: '知识图谱' })
      expect(cardIds()).toEqual(['mcp-market-memory'])
      expect(statuses()).toEqual(
        shape === 'offline' ? ['暂时无法连接官方市场，仍可使用内置目录。'] : []
      )
      expect(alerts()).toEqual([])
      expect(loadMore()).toBeUndefined()
      await button(wrapper!, '文档').trigger('click')
      expect(cardIds()).toEqual([])
      await type('')
      expect(cardIds()).toEqual(builtinCardIds('docs'))
      expect(statuses()).toEqual([])
      expect(alerts()).toEqual([])
      expect(loadMore()).toBeUndefined()
      await button(wrapper!, '全部').trigger('click')
      expect(cardIds()).toEqual(builtinCardIds())
      expect(mocks.market).toHaveBeenCalledTimes(1)
    }
  )

  it('drops remote entries, the cursor and stale prompts when the query is cleared', async () => {
    mocks.market
      .mockResolvedValueOnce({ entries: [prime()], nextCursor: 'c1', offline: false })
      .mockRejectedValueOnce(new Error('bridge down'))
    await type('memory')
    await submit()
    expect(cardIds()).toEqual(memoryCards)
    await clickLoadMore()
    expect(cardIds()).toEqual(memoryCards)
    expect(alerts()).toEqual([loadError])
    await type('')
    expect(cardIds()).toEqual(builtinCardIds())
    expect(loadMore()).toBeUndefined()
    expect(alerts()).toEqual([])
    expect(statuses()).toEqual([])
  })
})

describe('MCP market cursor ownership', () => {
  it('keeps the cursor through surrounding whitespace and appends the next page deduplicated by capability id', async () => {
    const memory = builtin('memory')
    const echo = { ...memory, capability: { ...memory.capability, description: 'Stale echo.' } }
    mocks.market
      .mockResolvedValueOnce({
        entries: [
          echo,
          prime('First summary.'),
          prime('Duplicate summary.'),
          remote('registry-memory-backup', 'Memory Backup')
        ],
        nextCursor: 'c1',
        offline: false
      })
      .mockResolvedValueOnce({
        entries: [
          prime('Refreshed summary.'),
          remote('registry-memory-cache', 'Memory Cache'),
          // Same name as Memory Prime but a different capability id: a separate server.
          remote('registry-memory-twin', 'Memory Prime', 'Twin summary.')
        ],
        offline: false
      })
    const pageOne = [...memoryCards, 'mcp-market-registry-memory-backup']
    await type('memory')
    await submit()
    expect(mocks.market).toHaveBeenLastCalledWith({ query: 'memory' })
    expect(cardIds()).toEqual(pageOne)
    expect(wrapper!.get('[data-testid="mcp-market-memory"]').text()).not.toContain('Stale echo.')
    expect(wrapper!.get('[data-testid="mcp-market-registry-memory-prime"]').text()).toContain(
      'Duplicate summary.'
    )
    await type('  memory  ')
    expect(cardIds()).toEqual(pageOne)
    expect(loadMore()).toBeDefined()
    expect(disabled(loadMore())).toBe(false)
    await clickLoadMore()
    expect(mocks.market).toHaveBeenLastCalledWith({ query: 'memory', cursor: 'c1' })
    expect(cardIds()).toEqual([
      ...pageOne,
      'mcp-market-registry-memory-cache',
      'mcp-market-registry-memory-twin'
    ])
    expect(wrapper!.get('[data-testid="mcp-market-registry-memory-prime"]').text()).toContain(
      'Refreshed summary.'
    )
    expect(wrapper!.get('[data-testid="mcp-market-registry-memory-prime"]').text()).not.toContain(
      'Duplicate summary.'
    )
    expect(loadMore()).toBeUndefined()
  })

  it('sends the trimmed query from the first page and keys the cursor to that trimmed query', async () => {
    mocks.market.mockResolvedValueOnce({ entries: [prime()], nextCursor: 'c1', offline: false })
    await type('  memory  ')
    await submit()
    expect(mocks.market).toHaveBeenLastCalledWith({ query: 'memory' })
    expect(cardIds()).toEqual(memoryCards)
    await type('memory')
    expect(cardIds()).toEqual(memoryCards)
    expect(loadMore()).toBeDefined()
    await type(' memory ')
    expect(cardIds()).toEqual(memoryCards)
    await clickLoadMore()
    expect(mocks.market).toHaveBeenLastCalledWith({ query: 'memory', cursor: 'c1' })
  })

  it('hides the cursor and remote entries when the normalized query deviates and never revives them', async () => {
    mocks.market.mockResolvedValueOnce({
      entries: [alphaOne, alphaTwo],
      nextCursor: 'c1',
      offline: false
    })
    await type('alpha')
    await submit()
    expect(cardIds()).toEqual(['mcp-market-registry-alpha-one', 'mcp-market-registry-alpha-two'])
    expect(loadMore()).toBeDefined()
    await type(' beta ')
    expect(cards()).toHaveLength(0)
    expect(wrapper!.text()).toContain('No matching servers. Try searching the official registry.')
    expect(loadMore()).toBeUndefined()
    await type('alpha')
    expect(cards()).toHaveLength(0)
    expect(loadMore()).toBeUndefined()
    expect(mocks.market).toHaveBeenCalledTimes(1)
  })

  it('submits a changed query from the first page without the old cursor', async () => {
    mocks.market
      .mockResolvedValueOnce({ entries: [alphaOne], nextCursor: 'c1', offline: false })
      .mockResolvedValueOnce({ entries: [betaOne], nextCursor: 'cb', offline: false })
    await type('alpha')
    await submit()
    await type('beta')
    await submit()
    expect(mocks.market).toHaveBeenLastCalledWith({ query: 'beta' })
    expect(cardIds()).toEqual(['mcp-market-registry-beta-one'])
    await type('alpha')
    expect(cards()).toHaveLength(0)
    expect(loadMore()).toBeUndefined()
  })

  it('does not revive an empty-query remote page after typing and clearing', async () => {
    mocks.market
      .mockResolvedValueOnce({ entries: [zen, zeta], nextCursor: 'c1', offline: false })
      .mockResolvedValueOnce({ entries: [yoga], nextCursor: 'c2', offline: false })
    await submit()
    expect(mocks.market).toHaveBeenCalledWith({ query: '' })
    await clickLoadMore()
    expect(mocks.market).toHaveBeenLastCalledWith({ query: '', cursor: 'c1' })
    expect(cardIds()).toEqual([
      ...builtinCardIds(),
      'mcp-market-registry-zen',
      'mcp-market-registry-zeta',
      'mcp-market-registry-yoga'
    ])
    expect(loadMore()).toBeDefined()
    await type(' zen ')
    expect(cards()).toHaveLength(0)
    expect(loadMore()).toBeUndefined()
    await type('')
    expect(cardIds()).toEqual(builtinCardIds())
    expect(loadMore()).toBeUndefined()
    expect(statuses()).toEqual([])
    expect(alerts()).toEqual([])
    expect(mocks.market).toHaveBeenCalledTimes(2)
  })
})

describe('MCP market request lifecycle', () => {
  it.each(['resolves', 'rejects'] as const)(
    'ignores a superseded first-page response that %s after the newer request finished',
    async (settle) => {
      const first = deferred<McpMarketResult>(),
        second = deferred<McpMarketResult>()
      mocks.market.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
      await type('alpha')
      await submit()
      expect(disabled(submitButton())).toBe(true)
      expect(statuses()).toEqual(loading)
      await type('beta')
      await submit()
      expect(mocks.market).toHaveBeenLastCalledWith({ query: 'beta' })
      second.resolve({ entries: [betaOne], nextCursor: 'cb', offline: false })
      await flushPromises()
      expect(cardIds()).toEqual(['mcp-market-registry-beta-one'])
      await settleStale(first, settle)
      expect(cardIds()).toEqual(['mcp-market-registry-beta-one'])
      expect(statuses()).toEqual([])
      expect(alerts()).toEqual([])
      expect(mocks.market).toHaveBeenCalledTimes(2)
      await clickLoadMore()
      expect(mocks.market).toHaveBeenLastCalledWith({ query: 'beta', cursor: 'cb' })
    }
  )

  it.each(['resolves', 'rejects'] as const)(
    'keeps the newer first-page request busy when the superseded request %s first',
    async (settle) => {
      const first = deferred<McpMarketResult>(),
        second = deferred<McpMarketResult>()
      mocks.market.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
      await type('alpha')
      await submit()
      await type('beta')
      await submit()
      expect(mocks.market).toHaveBeenCalledTimes(2)
      await settleStale(first, settle)
      expect(disabled(submitButton())).toBe(true)
      expect(statuses()).toEqual(loading)
      expect(cards()).toHaveLength(0)
      expect(alerts()).toEqual([])
      second.resolve({ entries: [betaOne], nextCursor: 'cb', offline: false })
      await flushPromises()
      expect(cardIds()).toEqual(['mcp-market-registry-beta-one'])
      expect(disabled(submitButton())).toBe(false)
      expect(statuses()).toEqual([])
      expect(alerts()).toEqual([])
    }
  )

  it.each(['resolves', 'rejects'] as const)(
    'keeps both buttons disabled for the newer page request when a superseded request %s during it',
    async (settle) => {
      const first = deferred<McpMarketResult>(),
        second = deferred<McpMarketResult>(),
        third = deferred<McpMarketResult>()
      mocks.market
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise)
        .mockReturnValueOnce(third.promise)
      await type('alpha')
      await submit()
      await type('beta')
      await submit()
      second.resolve({ entries: [betaOne], nextCursor: 'cb', offline: false })
      await flushPromises()
      expect(cardIds()).toEqual(['mcp-market-registry-beta-one'])
      await button(wrapper!, 'Load more').trigger('click')
      await flushPromises()
      expect(mocks.market).toHaveBeenLastCalledWith({ query: 'beta', cursor: 'cb' })
      expect(disabled(submitButton())).toBe(true)
      expect(disabled(button(wrapper!, 'Load more'))).toBe(true)
      await settleStale(first, settle)
      expect(disabled(submitButton())).toBe(true)
      expect(disabled(button(wrapper!, 'Load more'))).toBe(true)
      expect(statuses()).toEqual(loading)
      expect(cardIds()).toEqual(['mcp-market-registry-beta-one'])
      expect(alerts()).toEqual([])
      third.resolve({ entries: [betaTwo], nextCursor: 'cc', offline: false })
      await flushPromises()
      expect(cardIds()).toEqual(['mcp-market-registry-beta-one', 'mcp-market-registry-beta-two'])
      expect(disabled(submitButton())).toBe(false)
      expect(disabled(button(wrapper!, 'Load more'))).toBe(false)
      expect(statuses()).toEqual([])
      expect(alerts()).toEqual([])
    }
  )

  it.each([
    ['first-page', 'resolves', 'changes'],
    ['first-page', 'goes offline', 'changes'],
    ['first-page', 'rejects', 'changes'],
    ['first-page', 'resolves', 'is cleared'],
    ['first-page', 'goes offline', 'is cleared'],
    ['first-page', 'rejects', 'is cleared'],
    ['load-more', 'resolves', 'changes'],
    ['load-more', 'goes offline', 'changes'],
    ['load-more', 'rejects', 'changes'],
    ['load-more', 'resolves', 'is cleared'],
    ['load-more', 'goes offline', 'is cleared'],
    ['load-more', 'rejects', 'is cleared']
  ] as const)(
    'drops a late %s response that %s after the query %s',
    async (stage, settle, change) => {
      if (stage === 'load-more') {
        mocks.market.mockResolvedValueOnce({
          entries: [alphaOne],
          nextCursor: 'c1',
          offline: false
        })
        await type('alpha')
        await submit()
      }
      const pending = deferred<McpMarketResult>()
      mocks.market.mockReturnValueOnce(pending.promise)
      if (stage === 'load-more') await clickLoadMore()
      else {
        await type('alpha')
        await submit()
      }
      expect(statuses()).toEqual(loading)
      await type(change === 'changes' ? 'beta' : '')
      expect(statuses()).toEqual([])
      if (settle === 'resolves')
        pending.resolve({ entries: [betaStale], nextCursor: 'cb', offline: false })
      else if (settle === 'goes offline') pending.resolve(offlinePage)
      else pending.reject(new Error('bridge down'))
      await flushPromises()
      expect(cardIds()).toEqual(change === 'changes' ? [] : builtinCardIds())
      expect(loadMore()).toBeUndefined()
      expect(statuses()).toEqual([])
      expect(alerts()).toEqual([])
    }
  )

  it.each([
    ['first-page', 'resolves'],
    ['first-page', 'rejects'],
    ['load-more', 'resolves'],
    ['load-more', 'rejects']
  ] as const)(
    'drops a %s response that %s after the query changed and was typed back',
    async (stage, settle) => {
      const page = { entries: [alphaOne], nextCursor: 'ca', offline: false }
      if (stage === 'load-more') {
        mocks.market.mockResolvedValueOnce({
          entries: [alphaTwo],
          nextCursor: 'c1',
          offline: false
        })
        await type('alpha')
        await submit()
      }
      const pending = deferred<McpMarketResult>()
      mocks.market.mockReturnValueOnce(pending.promise)
      if (stage === 'load-more') await clickLoadMore()
      else {
        await type('alpha')
        await submit()
      }
      expect(statuses()).toEqual(loading)
      await type(' beta ')
      await type('alpha')
      expect(statuses()).toEqual([])
      await settleStale(pending, settle, page)
      expect(cards()).toHaveLength(0)
      expect(loadMore()).toBeUndefined()
      expect(statuses()).toEqual([])
      expect(alerts()).toEqual([])
    }
  )

  it('keeps the request alive across a category switch and filters by the new category', async () => {
    const pending = deferred<McpMarketResult>()
    mocks.market.mockReturnValueOnce(pending.promise)
    await type('memory')
    await submit()
    await button(wrapper!, 'Developer tools').trigger('click')
    expect(statuses()).toEqual(loading)
    pending.resolve({ entries: [prime()], nextCursor: 'c1', offline: false })
    await flushPromises()
    expect(mocks.market).toHaveBeenCalledTimes(1)
    expect(cardIds()).toEqual(['mcp-market-registry-memory-prime'])
    expect(loadMore()).toBeDefined()
    await button(wrapper!, 'Productivity').trigger('click')
    expect(cardIds()).toEqual(['mcp-market-memory'])
    expect(loadMore()).toBeDefined()
  })

  it('refreshes the first page when the same query is submitted again and blocks re-entry while in flight', async () => {
    const pending = deferred<McpMarketResult>()
    mocks.market
      .mockResolvedValueOnce({ entries: [alphaOne], nextCursor: 'c1', offline: false })
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce({ entries: [alphaTwo], nextCursor: 'c2', offline: false })
    await type('alpha')
    await submit()
    expect(cardIds()).toEqual(['mcp-market-registry-alpha-one'])
    await submit()
    expect(mocks.market).toHaveBeenLastCalledWith({ query: 'alpha' })
    expect(disabled(submitButton())).toBe(true)
    expect(disabled(button(wrapper!, 'Load more'))).toBe(true)
    await submit()
    expect(mocks.market).toHaveBeenCalledTimes(2)
    pending.resolve({ entries: [alphaTwo], nextCursor: 'c2', offline: false })
    await flushPromises()
    expect(cardIds()).toEqual(['mcp-market-registry-alpha-two'])
    expect(disabled(submitButton())).toBe(false)
    await clickLoadMore()
    expect(mocks.market).toHaveBeenLastCalledWith({ query: 'alpha', cursor: 'c2' })
  })
})

describe('MCP market failure handling', () => {
  it.each(['offline', 'rejected'] as const)(
    'keeps matching built-in servers when the first page is %s and clears the search error on the next normalized change',
    async (shape) => {
      // An offline first page must not adopt a cursor even if the response carries one.
      if (shape === 'offline')
        mocks.market.mockResolvedValueOnce({ entries: [], nextCursor: 'cx', offline: true })
      else mocks.market.mockRejectedValueOnce(new Error('bridge down'))
      const error = shape === 'rejected' ? [loadError] : []
      await type('memory')
      await submit()
      expect(cardIds()).toEqual(['mcp-market-memory'])
      expect(statuses()).toEqual(shape === 'offline' ? [offlineHint] : [])
      expect(alerts()).toEqual(error)
      expect(loadMore()).toBeUndefined()
      expect(disabled(submitButton())).toBe(false)
      await type(' memory ')
      expect(alerts()).toEqual(error)
      await type('memory!')
      expect(alerts()).toEqual([])
      expect(cards()).toHaveLength(0)
    }
  )

  it.each(['offline', 'rejected'] as const)(
    'replaces the previous remote entries and cursor when a same-query refresh is %s',
    async (shape) => {
      mocks.market.mockResolvedValueOnce({ entries: [alphaOne], nextCursor: 'c1', offline: false })
      if (shape === 'offline')
        mocks.market.mockResolvedValueOnce({ entries: [], nextCursor: 'cx', offline: true })
      else mocks.market.mockRejectedValueOnce(new Error('bridge down'))
      await type('alpha')
      await submit()
      expect(cardIds()).toEqual(['mcp-market-registry-alpha-one'])
      expect(loadMore()).toBeDefined()
      await submit()
      expect(mocks.market).toHaveBeenCalledTimes(2)
      expect(cards()).toHaveLength(0)
      expect(loadMore()).toBeUndefined()
      expect(statuses()).toEqual(shape === 'offline' ? [offlineHint] : [])
      expect(alerts()).toEqual(shape === 'rejected' ? [loadError] : [])
      expect(disabled(submitButton())).toBe(false)
    }
  )

  it.each(['offline', 'rejected'] as const)(
    'keeps the first page and cursor when Load more is %s so it can be retried in place',
    async (shape) => {
      mocks.market.mockResolvedValueOnce({
        entries: [alphaOne, alphaTwo],
        nextCursor: 'c1',
        offline: false
      })
      if (shape === 'offline') mocks.market.mockResolvedValueOnce(offlinePage)
      else mocks.market.mockRejectedValueOnce(new Error('bridge down'))
      mocks.market.mockResolvedValueOnce({ entries: [alphaCache], offline: false })
      await type('alpha')
      await submit()
      await clickLoadMore()
      expect(cardIds()).toEqual(['mcp-market-registry-alpha-one', 'mcp-market-registry-alpha-two'])
      expect(disabled(button(wrapper!, 'Load more'))).toBe(false)
      expect(statuses()).toEqual(shape === 'offline' ? [offlineHint] : [])
      expect(alerts()).toEqual(shape === 'rejected' ? [loadError] : [])
      await clickLoadMore()
      expect(mocks.market).toHaveBeenLastCalledWith({ query: 'alpha', cursor: 'c1' })
      expect(cardIds()).toEqual([
        'mcp-market-registry-alpha-one',
        'mcp-market-registry-alpha-two',
        'mcp-market-registry-alpha-cache'
      ])
      expect(statuses()).toEqual([])
      expect(alerts()).toEqual([])
      expect(loadMore()).toBeUndefined()
    }
  )
})

describe('MCP market install flow', () => {
  it('filters locally, prefixes only cards with the market test id and shows Added after the parent writes the inventory back', async () => {
    const prefixed = [...wrapper!.element.querySelectorAll('[data-testid^="mcp-market-"]')]
    expect(prefixed).toHaveLength(15)
    expect(prefixed.every((element) => element.tagName === 'ARTICLE')).toBe(true)
    expect(wrapper!.element.querySelectorAll('article')).toHaveLength(15)
    await type('Memory')
    expect(cardIds()).toEqual(['mcp-market-memory'])
    expect(mocks.market).not.toHaveBeenCalled()
    mocks.install.mockResolvedValue(added('memory'))
    await button(wrapper!.get('[data-testid="mcp-market-memory"]'), 'Install').trigger('click')
    const review = dialog()!
    expect(document.getElementById(review.getAttribute('aria-labelledby')!)!.textContent).toBe(
      'Review server configuration'
    )
    expect(review.querySelector('[data-testid="mcp-install-preview"]')!.textContent).toContain(
      '@modelcontextprotocol/server-memory'
    )
    expect(
      [...document.querySelectorAll('[data-testid^="mcp-market-"]')].every(
        (element) => element.tagName === 'ARTICLE'
      )
    ).toBe(true)
    clickDialogButton('Confirm installation')
    await flushPromises()
    expect(mocks.install).toHaveBeenCalledWith({
      catalogId: 'mcp-catalog-memory',
      revision: inventory.revision
    })
    expect(dialog()).toBeNull()
    await type('')
    expect(cardIds()).toEqual(builtinCardIds())
    expect(disabled(button(wrapper!.get('[data-testid="mcp-market-memory"]'), 'Added'))).toBe(true)
    expect(wrapper!.findAll('[data-testid^="mcp-market-"] button:disabled')).toHaveLength(1)
  })

  it('clears the install error when the install is retried and marks the server added once it succeeds', async () => {
    mocks.install.mockRejectedValueOnce(new Error('save failed'))
    await button(wrapper!.get('[data-testid="mcp-market-memory"]'), 'Install').trigger('click')
    clickDialogButton('Confirm installation')
    await flushPromises()
    expect(dialogAlert()).toBe(installError)
    const retry = deferred<McpInventory>()
    mocks.install.mockReturnValueOnce(retry.promise)
    clickDialogButton('Confirm installation')
    await flushPromises()
    expect(mocks.install).toHaveBeenCalledTimes(2)
    expect(dialogAlert()).toBeUndefined()
    expect(dialogButton('Confirm installation').hasAttribute('disabled')).toBe(true)
    retry.resolve(added('memory'))
    await flushPromises()
    expect(dialog()).toBeNull()
    expect(disabled(button(wrapper!.get('[data-testid="mcp-market-memory"]'), 'Added'))).toBe(true)
  })

  it.each(['returns', 'is rejected'] as const)(
    'keeps the dialog install error when the in-flight search %s and when the query changes',
    async (settle) => {
      const pending = deferred<McpMarketResult>()
      mocks.market.mockReturnValueOnce(pending.promise)
      mocks.install.mockRejectedValue(new Error('save failed'))
      await submit()
      expect(statuses()).toEqual(loading)
      await button(wrapper!.get('[data-testid="mcp-market-memory"]'), 'Install').trigger('click')
      clickDialogButton('Confirm installation')
      await flushPromises()
      expect(dialogAlert()).toBe(installError)
      if (settle === 'returns')
        pending.resolve({ entries: [zen], nextCursor: 'c1', offline: false })
      else pending.reject(new Error('bridge down'))
      await flushPromises()
      expect(dialogAlert()).toBe(installError)
      clickDialogButton('Cancel')
      await flushPromises()
      expect(dialog()).toBeNull()
      // Both errors remain independent outside the dialog; clearing searchError keeps installError.
      expect(alerts()).toEqual(settle === 'returns' ? [installError] : [loadError, installError])
      expect(cards()).toHaveLength(settle === 'returns' ? 16 : 15)
      await type('memory')
      expect(alerts()).toEqual([installError])
      expect(cardIds()).toEqual(['mcp-market-memory'])
      // A reopened dialog starts clean: neither error leaks into it.
      await button(wrapper!.get('[data-testid="mcp-market-memory"]'), 'Install').trigger('click')
      await flushPromises()
      expect(dialogAlert()).toBeUndefined()
      clickDialogButton('Cancel')
      await flushPromises()
      expect(dialog()).toBeNull()
    }
  )

  it('surfaces an install error on the list view if the dialog closes while installing', async () => {
    const pending = deferred<McpInventory>()
    mocks.install.mockReturnValueOnce(pending.promise)
    await button(wrapper!.get('[data-testid="mcp-market-memory"]'), 'Install').trigger('click')
    clickDialogButton('Confirm installation')
    await flushPromises()
    dialog()!.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click()
    await flushPromises()
    expect(dialog()).toBeNull()
    pending.reject(new Error('save failed'))
    await flushPromises()
    expect(alerts()).toEqual([installError])
  })
})
