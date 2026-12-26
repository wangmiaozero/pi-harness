// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import MascotBackground from './MascotBackground.vue'
import { PET_THEME_ORDER } from '@renderer/pet/manifests'
import { MASCOT_IMAGES } from '@renderer/utils/mascot-images'

describe('MascotBackground', () => {
  it('renders no image for the none style', () => {
    const wrapper = mount(MascotBackground, { props: { style: 'none' } })

    expect(wrapper.find('[data-testid="page-mascot-background"]').exists()).toBe(false)
    expect(wrapper.find('img').exists()).toBe(false)
  })

  it.each([
    'deepseekPoster',
    'deepseekDream',
    'forgedDark',
    'mingYongleSunset',
    'xpClassic',
    'mistyJiangnan',
    'rainyRetreat',
    'summerKonbini',
    'viceCitySunset',
    'wuxiaWanderingSwordsman',
    'xuXiakeWandering',
    'communistUtopia',
    'paperBirds',
    'springOfTheGoat',
    'snowySpringFestival'
  ] as const)('renders no standing portrait for the %s wallpaper', (style) => {
    const wrapper = mount(MascotBackground, { props: { style } })

    expect(wrapper.find('[data-testid="page-mascot-background"]').exists()).toBe(false)
    expect(wrapper.find('img').exists()).toBe(false)
  })

  it('renders each standing portrait as decorative content', async () => {
    const wrapper = mount(MascotBackground, { props: { style: 'moonlitMaid' } })

    for (const style of PET_THEME_ORDER.filter(
      (style) => style !== 'deepseekPoster' && style !== 'deepseekDream'
    )) {
      await wrapper.setProps({ style })
      const background = wrapper.get('[data-testid="page-mascot-background"]')
      expect(background.attributes('data-style')).toBe(style)
      expect(background.attributes('aria-hidden')).toBe('true')
      expect(wrapper.get('img').attributes('src')).toBe(MASCOT_IMAGES[style])
      expect(wrapper.get('img').attributes('alt')).toBe('')
    }
  })

  it.each([
    'maidWhite',
    'office',
    'noirScholar',
    'moonlitMaid',
    'mingSnow',
    'zhangJuzhengSnow',
    'mingMoon',
    'ropeWhale',
    'ropePhoebe',
    'ropeClaude',
    'ropeDeepseek',
    'ropeGemini',
    'ropeGpt',
    'ropeGlm',
    'ropeGrok',
    'ropeKimi',
    'ropeQwen'
  ] as const)('keeps the %s portrait static even with pet animations enabled', (style) => {
    const wrapper = mount(MascotBackground, { props: { style, animated: true } })
    expect(wrapper.get('.pet-renderer').classes()).toContain('pet-motion-off')
  })
})
