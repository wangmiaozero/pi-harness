// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { i18n } from '@renderer/i18n'
import IntelMacNotice from './IntelMacNotice.vue'

const system = vi.hoisted(() => ({ info: vi.fn(), openExternal: vi.fn() }))
vi.mock('@renderer/composables/useApi', () => ({ getApi: () => ({ system }) }))

const intelMac = {
  packaged: true,
  platform: 'darwin',
  arch: 'x64',
  runningUnderARM64Translation: false
}
const notice = () => document.querySelector('[data-testid="intel-mac-notice"]')
let wrapper: VueWrapper | undefined

async function launch(overrides = {}) {
  system.info.mockResolvedValue({ ...intelMac, ...overrides })
  wrapper = mount(IntelMacNotice, { global: { plugins: [i18n] }, attachTo: document.body })
  await flushPromises()
}

afterEach(() => {
  wrapper?.unmount()
  localStorage.clear()
  vi.resetAllMocks()
})

it.each([
  { arch: 'arm64' },
  { platform: 'win32' },
  { platform: 'linux' },
  { runningUnderARM64Translation: true },
  { packaged: false }
])('does not prompt on %o', async (overrides) => {
  await launch(overrides)
  expect(notice()).toBeNull()
  expect(system.openExternal).not.toHaveBeenCalled()
})

it('explains retirement on an installed Intel Mac and remembers dismissal across launches', async () => {
  await launch()
  expect(notice()?.textContent).toContain('2027')
  expect(notice()?.textContent).toContain('macos-15-intel')
  expect(system.openExternal).not.toHaveBeenCalled()
  document.querySelector<HTMLButtonElement>('[role="dialog"] footer button')!.click()
  await flushPromises()
  expect(system.openExternal).toHaveBeenCalledExactlyOnceWith(
    'https://github.com/actions/runner-images/issues/15456'
  )
  document.querySelector<HTMLButtonElement>('[data-testid="intel-mac-acknowledge"]')!.click()
  await flushPromises()
  expect(notice()).toBeNull()
  wrapper!.unmount()
  await launch()
  expect(notice()).toBeNull()
})
