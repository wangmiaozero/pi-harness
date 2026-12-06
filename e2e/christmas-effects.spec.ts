import fs from 'node:fs'
import path from 'node:path'
import { test, expect, type Page } from './fixtures'

test.use({ christmasTheme: true })

/** A skin chosen earlier must light up on the next launch, before any settings change. */
const persistedSkin = test.extend({
  piAgentDir: async ({ testUserData }, use) => {
    const root = path.resolve(import.meta.dirname, '..')
    const piAgentDir = path.join(testUserData, 'mock-pi')
    fs.cpSync(path.join(root, 'fixtures', 'mock-pi'), piAgentDir, { recursive: true })
    fs.writeFileSync(
      path.join(testUserData, 'settings.json'),
      JSON.stringify({
        language: 'zh-CN',
        mascotUnlocked: true,
        mascotStyle: 'christmasSnowman',
        customSkinId: null,
        petAnimations: true
      })
    )
    await use(piAgentDir)
  }
})

async function paintedPixels(page: Page): Promise<number> {
  return page.getByTestId('christmas-snow-overlay').evaluate((element) => {
    const canvas = element as HTMLCanvasElement
    const data = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data
    let painted = 0
    if (data) for (let i = 3; i < data.length; i += 4) if (data[i] > 0) painted += 1
    return painted
  })
}

async function waitForComposerGift(
  page: Page,
  openedAtX?: number
): Promise<{ x: number; y: number }> {
  let point: { x: number; y: number } | null = null
  await expect
    .poll(
      async () => {
        point = await page.getByTestId('chat-composer').evaluate(async (element, openedX) => {
          const { left, right, top } = element.getBoundingClientRect()
          const y = top - 12
          const root = document.documentElement
          const isGiftAt = (x: number) => {
            const target = document.elementFromPoint(x, y)
            if (!target) return false
            target.dispatchEvent(
              new PointerEvent('pointermove', {
                bubbles: true,
                isPrimary: true,
                pointerType: 'mouse',
                clientX: x,
                clientY: y
              })
            )
            return root.dataset.snowCursor === 'grab'
          }

          const candidates: number[] = []
          for (let x = left + 20; x < right - 20; x += 12) {
            if (openedX !== undefined && Math.abs(x - openedX) < 52) continue
            if (isGiftAt(x)) candidates.push(x)
          }
          if (candidates.length === 0) return null

          // Confirm the point is still clickable after the snow scene advances a frame.
          await new Promise(requestAnimationFrame)
          const x = candidates.find(
            (candidate) => isGiftAt(candidate - 6) && isGiftAt(candidate + 6)
          )
          return x === undefined ? null : { x, y }
        }, openedAtX)
        return point
      },
      { message: 'a Santa gift becomes clickable above the composer' }
    )
    .not.toBeNull()
  return point!
}

test('Christmas skin runs the snow scene with a floating control panel', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.locator('a[href="#/settings"]').click()
  await page.getByTestId('settings-section-mascot').click()
  await page.getByTestId('mascot-unlock-answer').fill('1024')
  await page.getByRole('button', { name: /解锁|Unlock/, exact: true }).click()
  await page.locator('[data-mascot-option="christmasSnowman"]').click()
  await expect(page.locator('html')).toHaveAttribute('data-visual-skin', 'christmas-snowman')

  const overlay = page.getByTestId('christmas-snow-overlay')
  const titlebarTrim = page.getByTestId('christmas-titlebar-trim')
  await expect(overlay).toBeVisible()
  await expect(overlay).toHaveCSS('pointer-events', 'none')
  await expect(titlebarTrim).toBeVisible()
  await expect(titlebarTrim).toHaveCSS('pointer-events', 'none')
  await expect(page.getByTestId('christmas-garland')).toHaveCount(0)
  const sceneImages = page.getByTestId('christmas-scene').locator('img')
  await expect(sceneImages).toHaveCount(5)
  await sceneImages.evaluateAll((images) =>
    Promise.all(images.map((image) => (image as HTMLImageElement).decode()))
  )
  await expect.poll(() => paintedPixels(page)).toBeGreaterThan(200)

  // The overlay must not block the app underneath.
  await page.locator('a[href="#/workspace"]').click()
  await expect(page.getByTestId('chat-composer')).toBeVisible()
  // Sidebar tabs and the composer act as snow surfaces.
  await expect(page.getByTestId('workspace-section-tabs')).toHaveAttribute('data-snow-surface', '')

  const toggle = page.getByTestId('christmas-snow-panel-toggle')
  const card = page.getByTestId('christmas-snow-panel-card')
  const button = (await toggle.boundingBox())!
  await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2)
  await page.mouse.down()
  await page.mouse.move(155, 245, { steps: 8 })
  await page.mouse.up()
  const moved = (await toggle.boundingBox())!
  expect(moved.x + moved.width / 2).toBeCloseTo(155)
  expect(moved.y + moved.height / 2).toBeCloseTo(245)
  await expect(card).toHaveCount(0)

  await toggle.click()
  await expect(card).toBeVisible()
  const panel = (await card.boundingBox())!
  expect(panel.x).toBeGreaterThan(moved.x + moved.width)
  expect(panel.y).toBeGreaterThanOrEqual(0)
  expect(panel.y + panel.height).toBeLessThanOrEqual(900)
  const lights = card.getByRole('switch', { name: '彩灯串' })
  await expect(lights).toHaveAttribute('aria-checked', 'true')
  const workspaceLayout = [
    'app-navigation-rail',
    'workspace-sidebar',
    'chat-scroller',
    'chat-composer'
  ].map((id) => page.getByTestId(id))
  const layoutWithLights = await Promise.all(workspaceLayout.map((region) => region.boundingBox()))
  await lights.click()
  await expect(lights).toHaveAttribute('aria-checked', 'false')
  await expect(titlebarTrim).toHaveCount(0)
  expect(await Promise.all(workspaceLayout.map((region) => region.boundingBox()))).toEqual(
    layoutWithLights
  )
  await expect
    .poll(() =>
      page.evaluate(
        () => JSON.parse(localStorage.getItem('pi-harness.christmas-effects.v1') ?? '{}').lights
      )
    )
    .toBe(false)
  for (const [before, after] of [
    ['经典', '冰蓝'],
    ['经典红', '极地蓝']
  ]) {
    const previous = card.getByRole('radio', { name: before, exact: true })
    const selected = card.getByRole('radio', { name: after, exact: true })
    await expect(previous.getByTestId('christmas-swatch-selected')).toBeVisible()
    await selected.click()
    await expect(selected).toHaveAttribute('aria-checked', 'true')
    await expect(selected.getByTestId('christmas-swatch-selected')).toBeVisible()
    await expect(previous.getByTestId('christmas-swatch-selected')).toHaveCount(0)
  }
  await card.getByTestId('christmas-action-snowman').click()
  await card.getByTestId('christmas-action-santa').click()
  await page.keyboard.press('Escape')
  await expect(card).toHaveCount(0)

  await page.locator('a[href="#/settings"]').click()
  await page.getByTestId('settings-section-mascot').click()
  const animations = page.getByRole('switch', { name: '启用动画' })
  await animations.click()
  await expect(animations).toHaveAttribute('aria-checked', 'false')
  await expect(overlay).toHaveCount(0)
  await expect(toggle).toHaveCount(0)
  const garland = titlebarTrim.getByTestId('christmas-garland')
  await expect(garland).toBeVisible()
  const [garlandBox, navigationBox] = await Promise.all([
    garland.boundingBox(),
    page.getByTestId('app-navigation-rail').boundingBox()
  ])
  expect(garlandBox!.y).toBeCloseTo(navigationBox!.y)
  expect(garlandBox!.y + garlandBox!.height).toBeGreaterThan(navigationBox!.y)

  await animations.click()
  await expect(overlay).toBeVisible()
  await page.locator('[data-mascot-option="none"]').click()
  await expect(page.locator('html')).not.toHaveAttribute('data-visual-skin', 'christmas-snowman')
  await expect(overlay).toHaveCount(0)
})

persistedSkin('lights up a persisted Christmas skin right after startup', async ({ page }) => {
  await expect(page.locator('html')).toHaveAttribute('data-visual-skin', 'christmas-snowman')
  const overlay = page.getByTestId('christmas-snow-overlay')
  await expect(overlay).toBeVisible()
  await expect(page.getByTestId('christmas-snow-panel-toggle')).toBeVisible()
  await expect.poll(() => paintedPixels(page)).toBeGreaterThan(200)
})

persistedSkin('draws complete ground snowmen in front of the composer', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 740 })
  await page.locator('a[href="#/workspace"]').click()
  const composer = page.getByTestId('chat-composer')
  await expect(composer).toBeVisible()
  const composerBefore = await composer.boundingBox()

  await page.getByTestId('christmas-snow-panel-toggle').click()
  const card = page.getByTestId('christmas-snow-panel-card')
  const panelSnow = card.getByRole('switch', { name: '面板上积雪' })
  await panelSnow.click()
  await expect(panelSnow).toHaveAttribute('aria-checked', 'false')

  // Build a row along the floor so some snowmen stand in front of the composer.
  const buildSnowman = card.getByTestId('christmas-action-snowman')
  for (let i = 0; i < 8; i++) await buildSnowman.click()
  await page.keyboard.press('Escape')
  await expect(card).toHaveCount(0)

  const overlay = page.getByTestId('christmas-snow-overlay')
  await expect(overlay).toHaveCSS('pointer-events', 'none')
  await expect
    .poll(() =>
      overlay.evaluate((element) => {
        const canvas = element as HTMLCanvasElement
        const context = canvas.getContext('2d')!
        const frame = canvas.getBoundingClientRect()
        const input = document
          .querySelector('[data-testid="chat-composer"] .composer-band')!
          .getBoundingClientRect()
        const scale = canvas.width / frame.width
        const left = Math.ceil((input.left + 4 - frame.left) * scale)
        const right = Math.floor((input.right - 4 - frame.left) * scale)
        const top = Math.ceil((Math.max(input.top, frame.bottom - 101) - frame.top) * scale)
        const bottom = Math.floor((Math.min(input.bottom, frame.bottom - 88) - frame.top) * scale)
        if (right <= left || bottom <= top) return false

        const width = right - left
        const hats = context.getImageData(left, top, width, bottom - top).data
        const snowAt = (x: number, depth: number) => {
          const y = Math.floor((frame.height - depth) * scale)
          const [r, g, b, alpha] = context.getImageData(x, y, 1, 1).data
          return r >= 210 && g >= 220 && b >= 232 && alpha === 255
        }
        for (let i = 0; i < hats.length; i += 4) {
          // The red hat band must be visible inside the masked composer, with both balls below it.
          if (hats[i] !== 196 || hats[i + 1] !== 37 || hats[i + 2] !== 50 || hats[i + 3] !== 255)
            continue
          const x = left + ((i / 4) % width)
          if (snowAt(x, 66) && snowAt(x, 21)) return true
        }
        return false
      })
    )
    .toBe(true)
  expect(await composer.boundingBox()).toEqual(composerBefore)
})

persistedSkin('opens and rotates Christmas wishes when gifts are clicked', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 740 })
  await page.locator('a[href="#/workspace"]').click()
  const composer = page.getByTestId('chat-composer')
  await expect(composer).toBeVisible()
  const composerBefore = await composer.boundingBox()
  const wish = page.getByTestId('christmas-gift-wish')
  await page.getByTestId('christmas-snow-panel-toggle').click()
  const card = page.getByTestId('christmas-snow-panel-card')
  // Gifts are the only objects with a grab cursor in this scene.
  for (const name of ['下雪', '滚雪球', '圣诞树', '圣诞老人飞过', '自动铲雪车']) {
    await card.getByRole('switch', { name, exact: true }).click()
  }
  await card.getByTestId('christmas-action-clear').click()
  await card.getByTestId('christmas-action-santa').click()
  await page.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
  await expect(wish).toHaveCount(0)

  const firstGift = await waitForComposerGift(page)
  await page.mouse.click(firstGift.x, firstGift.y)
  await expect(wish).toHaveText('愿你天天开心，日子里常有小惊喜！')
  await expect(page.getByRole('status').filter({ has: wish })).toHaveCount(1)
  await expect(wish).toHaveCSS('pointer-events', 'none')
  const first = (await wish.boundingBox())!
  expect(first.y + first.height).toBeLessThan(firstGift.y)

  const secondGift = await waitForComposerGift(page, firstGift.x)
  await page.mouse.click(secondGift.x, secondGift.y)
  await expect(wish).toHaveText('愿你忙里有闲，累了就好好休息。')
  await expect(wish).toHaveCount(1)
  await expect(wish).toHaveCount(0)
  expect(await composer.boundingBox()).toEqual(composerBefore)
})

persistedSkin('draws snow and the plow in front of sidebar controls', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 740 })
  await page.locator('a[href="#/workspace"]').click()
  const settingsLink = page.getByTestId('navigation-settings')
  const railBesideTabs = page.locator('[data-nav-id="images"]')
  const newSession = page.getByTestId('workspace-new-session')
  const workspaceTab = page.getByTestId('workspace-section-workspace')
  const overlay = page.getByTestId('christmas-snow-overlay')
  await expect(settingsLink).toBeVisible()
  await expect(railBesideTabs).toBeVisible()
  await expect(newSession).toBeVisible()
  await expect(workspaceTab).toBeVisible()
  await expect(overlay).toBeVisible()

  const paintedOver = async (target: ReturnType<Page['getByTestId']>) =>
    overlay.evaluate(
      (element, button) => {
        const canvas = element as HTMLCanvasElement
        const context = canvas.getContext('2d')!
        const frame = canvas.getBoundingClientRect()
        const scale = canvas.width / frame.width
        const left = Math.max(0, Math.ceil((button.x + 3 - frame.left) * scale))
        const top = Math.max(0, Math.ceil((button.y + 3 - frame.top) * scale))
        const right = Math.min(
          canvas.width,
          Math.floor((button.x + button.width - 3 - frame.left) * scale)
        )
        const bottom = Math.min(
          canvas.height,
          Math.floor((button.y + button.height - 3 - frame.top) * scale)
        )
        if (right <= left || bottom <= top) return 0
        const data = context.getImageData(left, top, right - left, bottom - top).data
        let painted = 0
        for (let i = 3; i < data.length; i += 4) if (data[i] > 0) painted += 1
        return painted
      },
      (await target.boundingBox())!
    )

  // Falling snow passes in front of these controls instead of being masked out.
  await expect.poll(() => paintedOver(settingsLink), { timeout: 15_000 }).toBeGreaterThan(0)
  await expect.poll(() => paintedOver(railBesideTabs)).toBeGreaterThan(0)
  await expect.poll(() => paintedOver(newSession)).toBeGreaterThan(0)
  await expect.poll(() => paintedOver(workspaceTab)).toBeGreaterThan(0)

  // With snowfall, trees, Santa and the auto plow off, only a plow can repaint the gear.
  await page.getByTestId('christmas-snow-panel-toggle').click()
  const card = page.getByTestId('christmas-snow-panel-card')
  for (const name of ['下雪', '圣诞树', '圣诞老人飞过', '自动铲雪车']) {
    await card.getByRole('switch', { name, exact: true }).click()
  }
  await card.getByTestId('christmas-action-clear').click()
  await expect.poll(() => paintedOver(settingsLink), { timeout: 10_000 }).toBe(0)

  // Santa is the top layer, so the sleigh stays visible over the masked chat.
  await card.getByTestId('christmas-action-santa').click()
  const chat = page.locator('.chat-scroller')
  await expect
    .poll(
      async () =>
        overlay.evaluate(
          (element, box) => {
            const canvas = element as HTMLCanvasElement
            const context = canvas.getContext('2d')!
            const frame = canvas.getBoundingClientRect()
            const scale = canvas.width / frame.width
            const left = Math.max(0, Math.floor((box.x - frame.left) * scale))
            const top = Math.max(0, Math.floor((box.y - frame.top) * scale))
            const right = Math.min(
              canvas.width,
              Math.ceil((box.x + box.width - frame.left) * scale)
            )
            const bottom = Math.min(
              canvas.height,
              Math.ceil((box.y + Math.min(box.height, 280) - frame.top) * scale)
            )
            if (right <= left || bottom <= top) return 0
            const data = context.getImageData(left, top, right - left, bottom - top).data
            let suit = 0
            for (let i = 0; i < data.length; i += 4) {
              const [r, g, b, alpha] = [data[i], data[i + 1], data[i + 2], data[i + 3]]
              if (alpha > 200 && r > 180 && r < 235 && g < 80 && b < 90) suit += 1
            }
            return suit
          },
          (await chat.boundingBox())!
        ),
      { timeout: 15_000 }
    )
    .toBeGreaterThan(20)

  await card.getByTestId('christmas-action-plow').click()
  await page.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
  await expect.poll(() => paintedOver(settingsLink), { timeout: 15_000 }).toBeGreaterThan(0)

  // The controls still work under the snow layer.
  await page.getByTestId('workspace-section-tools').click()
  await expect(page.getByTestId('workspace-section-tools')).toHaveAttribute('aria-pressed', 'true')
  await settingsLink.click()
  await expect(page).toHaveURL(/#\/settings/)
})
