import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from './fixtures'

function seedSession(agentDir: string, cwd: string, id: string, prompt: string, timestamp: string) {
  const sessionDir = path.join(
    agentDir,
    'sessions',
    `--${path
      .resolve(cwd)
      .replace(/^[/\\]/, '')
      .replace(/[/\\:]/g, '-')}--`
  )
  fs.mkdirSync(sessionDir, { recursive: true })
  fs.writeFileSync(
    path.join(sessionDir, `${timestamp.replace(/[:.]/g, '-')}_${id}.jsonl`),
    [
      JSON.stringify({ type: 'session', version: 3, id, timestamp, cwd }),
      JSON.stringify({
        type: 'message',
        id: 'user-1',
        parentId: null,
        timestamp,
        message: { role: 'user', content: prompt, timestamp: Date.parse(timestamp) }
      })
    ].join('\n') + '\n'
  )
}

async function openSession(page: import('@playwright/test').Page, id: string, title: string) {
  await page.locator('a[href="#/workspace"]').click()
  await page.getByTestId('workspace-refresh').click()
  await page
    .getByTestId(`session-row-${id}`)
    .getByRole('button', { name: title, exact: true })
    .click()
}

test('keeps the caret on the new line after Shift+Enter', async ({
  page,
  workspaceRoot,
  piAgentDir
}) => {
  const project = path.join(workspaceRoot, 'newline-project')
  const sessionId = '01a026a4-0796-73ff-990a-a2be21983611'
  fs.mkdirSync(project, { recursive: true })
  seedSession(piAgentDir, project, sessionId, 'Newline check', '2026-09-02T05:00:00.000Z')

  await openSession(page, sessionId, 'Newline check')

  const input = page.getByTestId('chat-composer').getByTestId('composer-editor')
  await input.click()
  await input.pressSequentially('first line')
  await input.press('Shift+Enter')
  await input.pressSequentially('second line')
  await input.press('Shift+Enter')
  await input.pressSequentially('third line')

  // Typing after Shift+Enter must land on the new line instead of jumping
  // back in front of the first character.
  await expect(input).toHaveText('first line\nsecond line\nthird line')

  // The caret also stays usable when editing the new line from its start.
  await input.press('Home')
  await input.pressSequentially('edited ')
  await expect(input).toHaveText('first line\nsecond line\nedited third line')

  // A break inserted mid-line splits the text without moving the caret away.
  await input.press('ArrowUp')
  await input.press('End')
  await input.pressSequentially('!')
  await expect(input).toHaveText('first line\nsecond line!\nedited third line')
})

test('keeps the caret after pasting text into the composer', async ({
  page,
  electronApp,
  workspaceRoot,
  piAgentDir
}) => {
  const project = path.join(workspaceRoot, 'paste-project')
  const sessionId = '01a026a4-0796-73ff-990a-a2be21983612'
  fs.mkdirSync(project, { recursive: true })
  seedSession(piAgentDir, project, sessionId, 'Paste check', '2026-09-02T06:00:00.000Z')

  await openSession(page, sessionId, 'Paste check')

  const input = page.getByTestId('chat-composer').getByTestId('composer-editor')
  await input.click()

  await electronApp.evaluate(
    ({ clipboard }, text) => clipboard.writeText(text),
    'first line\r\nsecond line'
  )
  await input.press('ControlOrMeta+V')
  await input.pressSequentially(' typed')
  await expect(input).toHaveText('first line\nsecond line typed')

  // A pasted block ending with a line break keeps typing on the new line
  // instead of jumping back in front of the pasted text.
  await electronApp.evaluate(({ clipboard }) => clipboard.writeText('\nthird line\n'))
  await input.press('ControlOrMeta+V')
  await input.pressSequentially('fourth line')
  await expect(input).toHaveText('first line\nsecond line typed\nthird line\nfourth line')
})
