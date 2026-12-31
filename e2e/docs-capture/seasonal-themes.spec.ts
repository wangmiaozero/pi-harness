import fs from 'node:fs/promises'
import path from 'node:path'
import { expect, test } from '../fixtures'
import { setupScenePack } from './scene-helpers'

const spring = 'spring-of-the-goat'
const snow = 'snowy-spring-festival'
const springZip = '/theme-' + spring + '.zip'
const snowZip = '/theme-' + snow + '.zip'

test.describe('January prefetch', () => {
  test.use({ seasonalDate: '2028-01-01' })
  const { downloads } = setupScenePack(spring, snow)

  test('quietly installs both spring themes without applying them', async ({ page }) => {
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const off = window.piSwitch.on('market-progress', ({ phase, name }) => {
            if (phase === 'error') {
              off()
              reject(new Error('Unexpected install failure for ' + name))
            }
            if (phase === 'done') void check()
          })
          async function check() {
            const { themes } = await window.piSwitch.market.installed()
            if (themes.length === 2) {
              off()
              resolve()
            }
          }
          void check()
        })
    )
    expect(downloads).toEqual([springZip, snowZip])
    await expect(page.getByTestId('spring-theme-offer')).toHaveCount(0)
    expect(await page.evaluate(() => window.piSwitch.seasonal.offer())).toBeNull()
    expect(
      await page.evaluate(async () => (await window.piSwitch.settings.get()).mascotUnlocked)
    ).toBe(false)
  })
})

test.describe('Spring invitation', () => {
  test.use({ seasonalDate: '2028-01-26' })
  const { downloads, capture } = setupScenePack(spring, snow)

  test('offers both themes every opening, persists the choice and reuses the downloads', async ({
    page
  }) => {
    const invitation = page.getByTestId('spring-theme-offer')
    const accept = page.getByTestId('spring-theme-accept')
    const goat = page.getByTestId('spring-theme-springOfTheGoat')
    const sheep = page.getByTestId('spring-theme-snowySpringFestival')
    await expect(invitation).toBeVisible()
    await expect(invitation.locator('img')).toHaveCount(2)
    await invitation
      .locator('img')
      .evaluateAll((images) => Promise.all(images.map((img) => img.decode())))
    await capture(page, 'spring-choice')
    await page.getByTestId('spring-theme-decline').click()
    await expect(invitation).toHaveCount(0)
    expect(
      await page.evaluate(async () => (await window.piSwitch.settings.get()).mascotUnlocked)
    ).toBe(false)

    await page.clock.setFixedTime(new Date(2028, 0, 26, 12))
    await page.reload()
    await expect(invitation).toContainText('猴年新春')
    await expect(invitation.locator('img[src$="zodiac-monkey.webp"]')).toHaveCount(2)
    await sheep.check()
    await accept.click()
    await expect(page.locator('html')).toHaveAttribute('data-visual-skin', snow)
    await expect(invitation).toHaveCount(0)

    await page.reload()
    await expect(sheep).toBeChecked()
    await expect(accept).toBeDisabled()
    await capture(page, 'spring-current')
    await goat.check()
    await accept.click()
    await expect(page.locator('html')).toHaveAttribute('data-visual-skin', spring)
    await expect(invitation).toHaveCount(0)
    expect(downloads).toEqual([springZip, snowZip])
  })
})

test.describe('Manual spring download after the daily limit', () => {
  test.use({ seasonalDate: '2028-01-26' })
  const { downloads } = setupScenePack(spring, snow)

  test.beforeEach(async ({ testUserData }) => {
    await fs.writeFile(
      path.join(testUserData, 'prefetch-attempts.json'),
      JSON.stringify({
        day: new Date(2028, 0, 26).toDateString(),
        attempts: { [spring]: 3, [snow]: 3 }
      })
    )
  })

  test('lets the user download and apply a theme without another automatic request', async ({
    page,
    testUserData
  }) => {
    const invitation = page.getByTestId('spring-theme-offer')
    await expect(invitation).toBeVisible()
    expect(downloads).toEqual([])
    await page.getByTestId('spring-theme-snowySpringFestival').check()
    await page.getByTestId('spring-theme-accept').click()
    await expect(page.locator('html')).toHaveAttribute('data-visual-skin', snow)
    await expect(invitation).toHaveCount(0)
    const state = await fs.readFile(path.join(testUserData, 'seasonal-themes.json'), 'utf8')
    expect(JSON.parse(state)).toMatchObject({
      springOfTheGoatPrefetched: false,
      snowySpringFestivalPrefetched: true
    })
    await page.reload()
    await expect(invitation).toBeVisible()
    await expect(page.getByTestId('spring-theme-accept')).toBeDisabled()
    expect(downloads).toEqual([snowZip])
  })
})

test.describe('Christmas invitation', () => {
  test.use({ seasonalDate: '2029-12-31' })
  const { downloads } = setupScenePack('christmas')

  test('offers Christmas after a decline on December 31 and stops when active', async ({
    page
  }) => {
    const invitation = page.getByTestId('christmas-theme-offer')
    await expect(invitation).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(invitation).toHaveCount(0)
    await page.reload()
    await page.getByTestId('christmas-theme-accept').click()
    await expect(page.locator('html')).toHaveAttribute('data-visual-skin', 'christmas-snowman')
    await expect(invitation).toHaveCount(0)
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-visual-skin', 'christmas-snowman')
    await expect(page.getByTestId('startup-animation')).toHaveCount(0)
    await expect(invitation).toHaveCount(0)
    expect(downloads).toEqual(['/theme-christmas.zip'])
  })
})
