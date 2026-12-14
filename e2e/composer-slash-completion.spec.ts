import { test, expect } from './fixtures'

test('completes the best matching command inline, accepts it with Tab and runs it with Enter', async ({
  page
}) => {
  await page.locator('a[href="#/workspace"]').click()
  const add = page.getByTestId('workspace-new-session')
  await add.click()
  await expect(add).toBeEnabled()
  const session = await page.evaluate(() =>
    window.piSwitch.sessions.list(true).then(([item]) => item)
  )
  const composer = page.getByTestId('chat-composer')
  const editor = composer.getByTestId('composer-editor')
  const menu = page.getByTestId('composer-slash-menu')

  await editor.click()
  await editor.pressSequentially('/')
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('option', { name: /^\/compact/ })).toBeVisible()
  await expect(menu.getByRole('option', { name: /^\/session/ })).toBeVisible()
  await editor.pressSequentially('na')
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('option', { name: /^\/compact/ })).toHaveCount(0)
  await expect(menu.getByRole('option', { name: /^\/session/ })).toHaveCount(0)
  await expect(menu.getByRole('option', { name: /^\/name/ }).first()).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await expect(composer.getByTestId('composer-slash-ghost-text')).toHaveText('me')
  await expect(page.getByTestId('composer-slash-hint')).toContainText(/新会话名称/)

  await editor.press('Tab')
  await expect(menu).toBeHidden()
  await expect(editor).toHaveText('/name ')
  await expect(composer.getByTestId('composer-slash-ghost-text')).toContainText(/新会话名称/)

  await page.keyboard.insertText('Renamed by completion')
  await editor.press('Enter')
  await expect(page.getByTestId(`session-row-${session.id}`)).toContainText('Renamed by completion')
  await expect(editor).toBeEmpty()
})

test('keeps Skills listed and selectable in the slash menu', async ({ page }) => {
  await page.locator('a[href="#/workspace"]').click()
  const editor = page.getByTestId('composer-editor')
  const menu = page.getByTestId('composer-slash-menu')

  await editor.click()
  await editor.pressSequentially('/demo-skill')
  await expect(menu).toBeVisible()
  const skill = menu.getByRole('option', { name: /^\/skill:demo-skill/ })
  await expect(skill).toHaveAttribute('aria-selected', 'true')

  await editor.press('Tab')
  await expect(menu).toBeHidden()
  await expect(editor).toHaveText('/skill:demo-skill ')
})
