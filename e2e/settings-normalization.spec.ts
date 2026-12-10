import fs from 'node:fs'
import path from 'node:path'
import { test, expect, type Page } from './fixtures'
import type { TestInfo } from '@playwright/test'
import { DEFAULT_NO_PROGRESS_TIMEOUT_MS } from '../src/shared/workspace/no-progress-timeout'

const OUT_OF_RANGE_TIMEOUT_MS = 90_000_000

test.use({ themePacks: true })

async function screenshot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const directory = process.env.PI_HARNESS_QA_EVIDENCE_DIR ?? testInfo.outputDir
  fs.mkdirSync(directory, { recursive: true })
  await page.screenshot({ path: path.join(directory, name) })
}

async function readPetSleepMinutes(page: Page): Promise<number> {
  return page.evaluate(() => window.piSwitch.settings.get().then((s) => s.petSleepMinutes))
}

test('pet sleep minutes keep the typed digits after the field is cleared', async ({
  page
}, testInfo) => {
  await page.locator('a[href="#/settings"]').click()
  await page.getByTestId('settings-section-mascot').click()
  await page.getByTestId('mascot-unlock-answer').fill('1024')
  await page.getByRole('button', { name: /解锁|Unlock/, exact: true }).click()
  const grid = page.getByTestId('mascot-options-grid')
  await grid.locator('[data-mascot-option="noirScholar"]').click()
  await expect(page.getByTestId('mascot-theme-controls')).toBeVisible()

  const input = page.getByTestId('pet-sleep-minutes-input')
  await expect(input).toHaveValue('10')
  await input.fill('45')
  await expect.poll(() => readPetSleepMinutes(page)).toBe(45)

  await input.press('Backspace')
  await expect(input).toHaveValue('4')
  await input.press('Backspace')
  await expect(input).toHaveValue('')
  await input.press('9')
  await expect(input).toHaveValue('9')
  await input.press('0')
  await expect(input).toHaveValue('90')
  await expect.poll(() => readPetSleepMinutes(page)).toBe(90)
  await input.evaluate((element) => element.scrollIntoView({ block: 'center' }))
  await screenshot(page, testInfo, 'ac1-pet-sleep-typed.png')
})

test('an out-of-range timeout edited on disk reads back as 30 minutes', async ({
  page,
  testUserData
}, testInfo) => {
  const file = path.join(testUserData, 'settings.json')
  const settings = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>
  fs.writeFileSync(file, JSON.stringify({ ...settings, noProgressTimeoutMs: OUT_OF_RANGE_TIMEOUT_MS }))

  // The Windows startup repair rewrites an out-of-range file before launch, so the file is edited while the app runs.
  // The store then refuses its next write and drops its cache, so the read below loads the edited file.
  const outcome = await page.evaluate(async () => {
    try {
      await window.piSwitch.settings.set({ theme: 'soft-light' })
      return 'saved'
    } catch {
      return 'refused'
    }
  })
  expect(outcome).toBe('refused')
  expect(
    await page.evaluate(() =>
      window.piSwitch.settings.get().then((current) => current.noProgressTimeoutMs)
    )
  ).toBe(DEFAULT_NO_PROGRESS_TIMEOUT_MS)

  await page.locator('a[href="#/settings"]').click()
  await page.getByTestId('settings-section-workspace').click()
  await expect(page.getByTestId('no-progress-timeout-input')).toHaveValue('30')
  await screenshot(page, testInfo, 'ac2-no-progress-30.png')
})
