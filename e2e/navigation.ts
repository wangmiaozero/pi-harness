import { expect, type Page } from '@playwright/test'

/** Navigate through the user-visible overflow menu. */
export async function openOverflowPage(
  page: Page,
  destination: 'git' | 'ai-sessions' | 'skills'
): Promise<void> {
  const menu = page.getByTestId('navigation-more-menu')
  if (!(await menu.isVisible())) await page.getByTestId('navigation-more').click()
  await expect(menu).toBeVisible()
  await menu.locator(`a[href="#/${destination}"]`).click()
  await expect(page).toHaveURL(new RegExp(`#/${destination}(?:[/?]|$)`))
  await expect(menu).toBeHidden()
}

/** Keep the manual selection path accessible during the seasonal offer period. */
export async function selectChristmasFromSettings(page: Page): Promise<void> {
  await page.addLocatorHandler(
    page.getByTestId('christmas-theme-decline'),
    async (button) => button.click(),
    { times: 1 }
  )
  await page.locator('a[href="#/settings"]').click()
  await page.getByTestId('settings-section-mascot').click()
  await page.getByTestId('mascot-unlock-answer').fill('1024')
  await page.getByRole('button', { name: /解锁|Unlock/, exact: true }).click()
  await page.locator('[data-mascot-option="christmasSnowman"]').click()
  await expect(page.locator('html')).toHaveAttribute('data-visual-skin', 'christmas-snowman')
}
