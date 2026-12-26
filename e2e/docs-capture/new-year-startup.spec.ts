import { test, expect } from '../fixtures'
import { setupScenePack } from './scene-helpers'

for (const [slug, style] of [
  ['spring-of-the-goat', 'springOfTheGoat'],
  ['snowy-spring-festival', 'snowySpringFestival']
] as const) {
  test.describe(slug, () => {
    const { install, capture } = setupScenePack(slug)

    test('opens both New Year doors inward to the live workspace', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      await install(page)
      await page.locator('a[href="#/workspace"]').click()
      const editor = page.getByTestId('composer-editor')
      await expect(editor).toBeVisible()
      // Keep performance.now() relative to each navigation for the startup animation budget.
      await page.addInitScript(() => {
        const year = Number(sessionStorage.getItem('test-spring-year'))
        const now = Date.now
        const offset = new Date(year, 0, 1, 12).getTime() - now()
        window.Date = new Proxy(Date, {
          construct(target, args) {
            return Reflect.construct(target, args.length ? args : [now() + offset])
          }
        })
        Date.now = () => now() + offset
      })
      await page.evaluate(() => sessionStorage.setItem('test-spring-year', '2027'))
      await page.reload()
      const gate = page.getByTestId('startup-animation')
      await expect(gate).toHaveAttribute('data-startup-variant', style)
      await expect(gate.locator('h1')).toHaveText('新年快乐')
      await expect(gate.locator('.year-blessing')).toHaveText('2027 年 · 祝你羊年大吉')
      await expect(gate.locator('.greeting p')).toHaveText(
        /^\p{Script=Han}{4}，\p{Script=Han}{4}$/u
      )
      await expect(gate.locator('.knocker')).toHaveCount(2)
      await expect(gate.locator('.knocker').first()).toHaveCSS('background-image', /goat-.*\.webp/)
      const opacity = await gate.locator('.greeting').evaluate(async (greeting) => {
        await Promise.all(greeting.getAnimations().map((animation) => animation.finished))
        return getComputedStyle(greeting).opacity
      })
      expect(opacity).toBe('1')
      await capture(page, 'new-year-greeting')
      await expect(gate).toHaveAttribute('data-flow-stage', 'opening')
      const swing = await gate.evaluate(async (scene) => {
        const left = scene.querySelector<HTMLElement>('.leaf.left')!
        const right = scene.querySelector<HTMLElement>('.leaf.right')!
        const depth = (leaf: HTMLElement, seam: number) => {
          const style = getComputedStyle(leaf)
          const hinge = parseFloat(style.transformOrigin)
          return new DOMMatrix(style.transform).transformPoint({ x: seam - hinge }).z
        }
        const depths: number[] = []
        let gap = 0
        while (scene.isConnected) {
          gap =
            (right.getBoundingClientRect().left - left.getBoundingClientRect().right) /
            scene.clientWidth
          // Both meeting edges should recede behind their hinges before we pass through.
          if (gap > 0.2 && gap < 0.8) {
            depths.push(depth(left, left.clientWidth), depth(right, 0))
          }
          await new Promise(requestAnimationFrame)
        }
        return { depths, gap }
      })
      expect(swing.depths.length).toBeGreaterThan(0)
      expect(Math.max(...swing.depths)).toBeLessThan(0)
      expect(swing.gap).toBeGreaterThan(0.98)
      await expect(gate).toHaveCount(0)
      await expect(page).toHaveURL(/#\/workspace$/)
      const animal = page.getByTestId('theme-scene').locator('[data-scene-subject]')
      await expect(animal).toHaveAttribute(
        'data-scene-subject',
        style === 'springOfTheGoat' ? 'goat' : 'sheep'
      )
      await editor.fill('新年快乐')
      await expect(editor).toContainText('新年快乐')

      await page.evaluate(() => sessionStorage.setItem('test-spring-year', '2028'))
      await page.reload()
      await expect(gate).toHaveAttribute('data-flow-stage', 'greeting')
      await expect(gate.locator('.year-blessing')).toHaveText('2028 年 · 祝你猴年大吉')
      await expect(gate.locator('.knocker').first()).toHaveCSS('background-image', /monkey-.*\.webp/)
      await gate.locator('.greeting').evaluate(async (node) => {
        await Promise.all(node.getAnimations().map((animation) => animation.finished))
      })
      await capture(page, 'new-year-monkey-greeting')
      await page.keyboard.press('Escape')
      await expect(gate).toHaveCount(0)
      await expect(animal).toHaveAttribute('data-scene-subject', 'monkey')
      await expect(animal).toHaveCSS('background-image', /zodiac-monkey\.webp/)
      if (style === 'springOfTheGoat') {
        await expect(page.getByTestId('theme-scene').locator('.sky-right')).toHaveAttribute('data-sign', '猴')
      }
      await capture(page, 'new-year-monkey')
      await editor.click()
      await expect(editor).toBeFocused()
    })
  })
}
