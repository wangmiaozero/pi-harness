// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
import { SETTINGS_DRAFT_KEY } from './draft-key'
import { setInstalledThemeAssets } from '@renderer/utils/visual-skin'
import MascotSettingsSection from './MascotSettingsSection.vue'

vi.mock('vue-i18n', () => ({ useI18n: () => ({ locale: ref('zh-CN'), t: (key: string) => key }) }))
vi.mock('@renderer/stores/settings', () => ({
  useSettingsStore: () => ({
    customSkins: [],
    importCustomSkin: vi.fn(),
    createCustomSkinProject: vi.fn(),
    unlockMascot: vi.fn()
  })
}))

const RouterLink = defineComponent({
  props: { to: { type: String, required: true } },
  setup(props, { slots }) {
    return () => h('a', { href: props.to }, slots.default?.())
  }
})

function mountSection() {
  const draft = ref({
    mascotUnlocked: true,
    mascotStyle: 'maidWhite' as const,
    customSkinId: null,
    petAnimations: true,
    petStatusText: true,
    petAutoSleep: false,
    petSleepMinutes: 10
  })
  const wrapper = mount(MascotSettingsSection, {
    global: {
      provide: { [SETTINGS_DRAFT_KEY as symbol]: draft },
      mocks: { $t: (key: string) => key },
      stubs: { RouterLink }
    }
  })
  return wrapper
}

function mountSleepSection() {
  const draft = ref({
    mascotUnlocked: true,
    mascotStyle: 'maidWhite' as const,
    customSkinId: null,
    petAnimations: true,
    petStatusText: true,
    petAutoSleep: true,
    petSleepMinutes: 10
  })
  const wrapper = mount(MascotSettingsSection, {
    global: {
      provide: { [SETTINGS_DRAFT_KEY as symbol]: draft },
      mocks: { $t: (key: string) => key },
      stubs: { RouterLink }
    }
  })
  return { wrapper, draft }
}

afterEach(() => {
  setInstalledThemeAssets(null)
})

describe('MascotSettingsSection', () => {
  it('keeps one selected scene subject per pack, even if a catalog preview fails', async () => {
    const item = {
      id: 'first',
      name: { 'en-US': 'First', 'zh-CN': '第一只' },
      image: 'assets/first.webp',
      thumbnail: 'assets/first-small.webp',
      scale: 1,
      anchorX: 0.5,
      anchorY: 0.85
    }
    const scene = {
      label: { 'en-US': 'Bird' },
      defaultId: 'first',
      layers: { base: 'assets/base.webp' },
      items: [
        item,
        {
          ...item,
          id: 'second',
          image: 'assets/second.webp',
          floating: true,
          name: { 'en-US': 'Second' },
          thumbnail: 'assets/second-small.webp'
        }
      ]
    }
    setInstalledThemeAssets([
      {
        packId: 'paper-birds',
        styles: ['paperBirds'],
        variants: [
          {
            id: 'paperBirds',
            skinId: 'paper-birds',
            name: 'Paper Birds',
            appearance: 'light',
            portrait: false,
            accent: '#99451e',
            frameWidth: 832,
            frameHeight: 832,
            scene
          }
        ]
      }
    ])
    const { wrapper, draft } = mountSleepSection()
    const card = '[data-mascot-option="paperBirds"]'
    await wrapper.get(card + ' img').trigger('error')
    await wrapper.get(card).trigger('click')
    expect(wrapper.find('[data-testid="mascot-theme-controls"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="scene-motion"]').exists()).toBe(false)
    expect(wrapper.get('[data-scene-option="first"]').text()).toBe('第一只')
    expect(wrapper.get('[data-scene-option="second"]').text()).toBe('Second')
    expect(wrapper.get('[data-scene-subject]').attributes('data-scene-subject')).toBe('first')
    expect(wrapper.get('.theme-scene').attributes('style')).not.toContain('second.webp')
    await wrapper.get('[data-scene-option="second"]').trigger('click')
    expect(wrapper.findAll('[data-scene-subject]')).toHaveLength(1)
    expect(wrapper.get('[data-scene-subject]').attributes('data-scene-subject')).toBe('second')
    expect(wrapper.find('.base').exists()).toBe(false)
    expect(draft.value).toMatchObject({ themeScenes: { 'paper-birds': { selected: 'second' } } })
    await wrapper.get('[data-testid="scene-visible"]').trigger('click')
    expect(wrapper.find('[data-scene-subject]').exists()).toBe(false)
    await wrapper.get('[data-testid="scene-reset"]').trigger('click')
    expect(wrapper.get('[data-scene-subject]').attributes('data-scene-subject')).toBe('first')
    Object.assign(draft.value, { themeScenes: { 'paper-birds': { selected: 'removed' } } })
    await nextTick()
    expect(wrapper.get('[data-scene-subject]').attributes('data-scene-subject')).toBe('first')
    setInstalledThemeAssets([])
    await nextTick()
    expect(wrapper.find('.theme-scene').exists()).toBe(false)
    wrapper.unmount()
  })

  it('shares the animation switch with a single-subject scene without offering a redundant picker', async () => {
    const label = { 'en-US': 'Goat', 'zh-CN': '生肖羊' }
    setInstalledThemeAssets([
      {
        packId: 'spring-of-the-goat',
        styles: ['springOfTheGoat'],
        cssImages: { '--market-spring-lantern': 'assets/lantern.svg' },
        variants: [
          {
            id: 'springOfTheGoat',
            skinId: 'spring-of-the-goat',
            name: 'Spring of the Goat',
            appearance: 'light',
            portrait: false,
            accent: '#c93424',
            frameWidth: 896,
            frameHeight: 896,
            scene: {
              label,
              defaultId: 'goat',
              layers: { texture: 'assets/paper.webp', base: 'assets/rock.webp' },
              items: [
                {
                  id: 'goat',
                  name: label,
                  image: 'assets/goat.webp',
                  thumbnail: 'assets/thumb.webp',
                  scale: 1,
                  anchorX: 0.5,
                  anchorY: 0.94
                }
              ]
            }
          }
        ]
      }
    ])
    const { wrapper, draft } = mountSleepSection()
    await wrapper.get('[data-mascot-option="springOfTheGoat"]').trigger('click')
    expect(wrapper.get('[data-testid="scene-options"] h3').text()).toBe('生肖羊')
    expect(wrapper.findAll('[data-scene-subject]')).toHaveLength(1)
    expect(wrapper.find('[data-scene-option]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="scene-reset"]').exists()).toBe(false)
    await wrapper.get('[data-testid="scene-motion"]').trigger('click')
    expect(draft.value.petAnimations).toBe(false)
    await wrapper.get('[data-testid="scene-texture"]').trigger('click')
    expect(wrapper.get('.theme-scene').attributes('style')).not.toContain('paper.webp')
    await wrapper.get('[data-testid="scene-visible"]').trigger('click')
    expect(wrapper.find('[data-scene-subject]').exists()).toBe(false)
    expect(wrapper.get('.theme-scene').attributes('style')).not.toContain('goat.webp')
    expect(wrapper.find('.base').exists()).toBe(true)
    setInstalledThemeAssets([])
    await nextTick()
    expect(wrapper.find('.theme-scene').exists()).toBe(false)
    expect(document.documentElement.style.getPropertyValue('--market-spring-lantern')).toBe('')
    wrapper.unmount()
  })

  it('hides uninstalled theme cards and their switches', () => {
    setInstalledThemeAssets([])
    const wrapper = mountSection()
    expect(wrapper.find('[data-mascot-option="maidWhite"]').exists()).toBe(false)
    expect(wrapper.find('[data-mascot-option="none"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-mascot-option]')).toHaveLength(1)
    expect(wrapper.find('[data-testid="missing-pack-preview"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="mascot-theme-controls"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="mascot-missing-theme"]').text()).toContain(
      'settings.marketMissingTheme'
    )
    expect(wrapper.text()).not.toContain('settings.marketMissingPet')
    wrapper.unmount()
  })

  it('shows the installed theme and its switches', () => {
    setInstalledThemeAssets([{ packId: 'maid-white', styles: ['maidWhite'] }])
    const wrapper = mountSection()
    expect(wrapper.find('[data-mascot-option="maidWhite"]').exists()).toBe(true)
    expect(wrapper.find('[data-mascot-option="office"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="mascot-theme-controls"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="mascot-missing-theme"]').exists()).toBe(false)
    wrapper.unmount()
  })
  it('groups the variants of one theme pack into a single card with a variant switcher', async () => {
    setInstalledThemeAssets([
      {
        packId: 'deepseek',
        styles: ['ropeDeepseek', 'ropeWhale', 'deepseekPoster', 'deepseekDream']
      }
    ])
    const wrapper = mountSection()
    const cards = wrapper.findAll('[data-mascot-pack]')
    expect(cards.map((card) => card.attributes('data-mascot-pack'))).toEqual(['none', 'deepseek'])
    const pack = wrapper.get('[data-mascot-pack="deepseek"]')
    const chips = pack.findAll('[data-mascot-variant]')
    expect(chips).toHaveLength(4)
    expect(pack.get('[data-mascot-option]').attributes('aria-pressed')).toBe('false')

    await pack.get('[data-mascot-variant="deepseekDream"]').trigger('click')
    expect(pack.get('[data-mascot-option]').attributes('data-mascot-option')).toBe('deepseekDream')
    expect(pack.get('[data-mascot-option]').attributes('aria-pressed')).toBe('true')
    expect(pack.get('[data-mascot-variant="deepseekDream"]').attributes('aria-pressed')).toBe(
      'true'
    )
    expect(pack.find('[data-testid="mascot-selected-badge"]').exists()).toBe(true)
    expect(wrapper.get('[data-mascot-option="none"]').attributes('aria-pressed')).toBe('false')

    await wrapper.get('[data-mascot-option="none"]').trigger('click')
    expect(pack.get('[data-mascot-option]').attributes('aria-pressed')).toBe('false')
    wrapper.unmount()
  })

  it('keeps the typed digits when the pet sleep field is cleared digit by digit', async () => {
    setInstalledThemeAssets([{ packId: 'maid-white', styles: ['maidWhite'] }])
    const { wrapper, draft } = mountSleepSection()
    const input = wrapper.get('input[data-testid="pet-sleep-minutes-input"]')
    expect((input.element as HTMLInputElement).value).toBe('10')
    await input.setValue('45')
    expect(draft.value.petSleepMinutes).toBe(45)
    await input.setValue('')
    expect((input.element as HTMLInputElement).value).toBe('')
    expect(draft.value.petSleepMinutes).toBe(45)
    await input.setValue('9')
    expect((input.element as HTMLInputElement).value).toBe('9')
    await input.setValue('90')
    expect((input.element as HTMLInputElement).value).toBe('90')
    expect(draft.value.petSleepMinutes).toBe(90)
    wrapper.unmount()
  })
})
