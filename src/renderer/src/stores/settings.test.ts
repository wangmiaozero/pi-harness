// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { watchEffect } from 'vue'
import type { AppSettings } from '@shared/ipc/api-types'
import { useSettingsStore } from './settings'

afterEach(() => {
  vi.unstubAllGlobals()
})

it('updates only scene subscribers on a subject change and still adopts other settings', async () => {
  setActivePinia(createPinia())
  const store = useSettingsStore()
  const values: Partial<AppSettings> = {
    language: 'en-US',
    theme: 'soft-light',
    mascotStyle: 'none',
    mascotUnlocked: true,
    customSkinId: null,
    chatContentMaxWidth: 760,
    petSleepMinutes: 10
  }
  const set = vi.fn(async (patch: Partial<AppSettings>) => ({ ...values, ...patch }))
  vi.stubGlobal('piSwitch', {
    settings: { get: async () => ({ ...values }), set },
    skins: { list: async () => [] }
  })
  await store.fetch()
  const initial = store.settings
  expect(initial).not.toBeNull()
  const readWidth = vi.fn()
  const stop = watchEffect(() => readWidth(store.settings?.chatContentMaxWidth))
  const themeScenes = {
    meadow: { selected: 'iris', visible: true, size: 90, intensity: 95, texture: true }
  }
  await store.patch({ themeScenes })
  expect(store.settings).toBe(initial)
  expect(store.settings?.themeScenes).toEqual(themeScenes)
  expect(readWidth).toHaveBeenCalledTimes(1)
  await store.patch({ themeScenes, chatContentMaxWidth: 840 })
  expect(readWidth).toHaveBeenCalledTimes(2)
  expect(readWidth).toHaveBeenLastCalledWith(840)
  expect(set).toHaveBeenCalledTimes(2)
  stop()
})
