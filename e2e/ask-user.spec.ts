import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from './fixtures'
import { ask, startQuestion } from './ask-user-fixture'
import { openStreamingProvider } from './streaming-provider'

test('asks through Pi, keeps drafts and returns one structured tool result to the model', async ({
  page,
  piAgentDir
}) => {
  const { provider, requests } = await openStreamingProvider(piAgentDir, [
    ask,
    { text: 'Decision received' }
  ])
  try {
    await startQuestion(page)
    const panel = page.getByTestId('ask-user')
    const submit = panel.getByTestId('ask-submit')
    const other = panel.getByTestId('ask-custom')
    const radios = panel.getByRole('radio')
    await expect(radios).toHaveCount(3)
    await expect(radios.last()).toContainText('其他')
    await expect(panel.locator('[aria-checked=true]')).toHaveCount(0)
    await expect(submit).toBeDisabled()
    await panel.press('c')
    await expect(other).toBeFocused()
    await other.fill('   ')
    await expect(submit).toBeDisabled()
    await other.fill('草稿')
    await other.press('Shift+Enter')
    await other.press('a')
    await expect(other).toHaveValue('草稿\na')
    await other.press('Escape')
    await panel.getByTestId('ask-reopen').click()
    await expect(other).toHaveValue('草稿\na')
    await radios.first().click()
    await submit.click()
    await panel.getByTestId('ask-back').click()
    await expect(radios.first()).toBeChecked()
    await radios.last().click()
    await expect(other).toHaveValue('草稿\na')
    await radios.nth(1).click()
    await submit.click()
    const checks = panel.getByRole('checkbox')
    await expect(checks).toHaveCount(3)
    await panel.press('ArrowDown')
    await expect(checks.first()).toBeFocused()
    await page.keyboard.press('Space')
    await expect(checks.first()).toBeChecked()
    await checks.last().click()
    const custom = '  我还需要一个固定按钮\n保留缩进  '
    await other.fill(custom)
    await other.dispatchEvent('compositionstart')
    await other.press('Enter')
    await other.dispatchEvent('compositionend')
    await expect(panel).toBeVisible()
    expect(requests).toHaveLength(1)
    await other.fill(custom)
    await submit.click()
    await expect(panel).toBeHidden()
    await expect(page.locator('.chat-scroller')).toContainText('Decision received')
    expect(requests).toHaveLength(2)
    const messages = requests[1].messages
    expect(messages.filter((m) => m.role === 'user')).toHaveLength(1)
    const result = messages.find((m) => m.role === 'tool')
    expect(JSON.parse(String(result?.content))).toMatchObject({
      status: 'submitted',
      answers: [
        { questionId: 'design', selectedOptionIds: ['open'] },
        { questionId: 'tools', selectedOptionIds: ['search', '__other__'], customAnswer: custom }
      ]
    })
    const history = page.getByTestId('ask-history')
    await expect(history).toHaveAttribute('data-status', 'submitted')
    await page.reload()
    await expect(history).toHaveAttribute('data-status', 'submitted')
    await history.locator('summary').click()
    await expect(history.locator('dd').last()).toContainText('保留缩进')
    await expect(panel).toHaveCount(0)
    expect(requests).toHaveLength(2)
  } finally {
    provider.closeAllConnections()
    provider.close()
  }
})

test('keeps pending questions isolated from other sessions and delivers a queued follow-up after skip', async ({
  page,
  piAgentDir
}) => {
  const { provider, requests } = await openStreamingProvider(piAgentDir, [
    ask,
    { text: 'Other session complete' },
    { text: 'Original task complete' },
    { text: 'Queued task complete' }
  ])
  try {
    await startQuestion(page)
    const panel = page.getByTestId('ask-user')
    await panel.getByRole('radio').last().click()
    await panel.getByTestId('ask-custom').fill('这个草稿只属于会话 A')
    const pending = await page.evaluate(() => window.piSwitch.agent.pendingQuestions())
    const session = pending.requests[0].sessionId
    await page.getByTestId('workspace-new-session').click()
    await expect(panel).toHaveCount(0)
    const editor = page.getByTestId('composer-editor')
    await editor.fill('另一个任务')
    await editor.press('Enter')
    await expect(page.locator('.chat-scroller')).toContainText('Other session complete')
    await page.getByTestId('session-row-' + session).click()
    await expect(panel.getByTestId('ask-custom')).toHaveValue('这个草稿只属于会话 A')
    await editor.fill('队列里保留这条消息')
    await editor.press('ControlOrMeta+Enter')
    await expect(page.getByTestId('composer-queue-item')).toContainText('队列里保留这条消息')
    expect(requests).toHaveLength(2)
    await panel.getByTestId('ask-skip').click()
    await expect(panel).toContainText('2 / 2')
    await panel.getByTestId('ask-skip').click()
    await expect(page.locator('.chat-scroller')).toContainText('Queued task complete')
    await expect(page.getByTestId('ask-history')).toHaveAttribute('data-status', 'skipped')
    const tool = requests[2].messages.find((m) => m.role === 'tool')
    expect(JSON.parse(String(tool?.content))).toMatchObject({
      status: 'skipped',
      answers: [{ skipped: true }, { skipped: true }]
    })
    expect(JSON.stringify(requests)).not.toContain('这个草稿只属于会话 A')
    expect(JSON.stringify(requests[3].messages)).toContain('队列里保留这条消息')
  } finally {
    provider.closeAllConnections()
    provider.close()
  }
})

test('restores live waits on renderer reload, scrolls long questions and releases the call on stop', async ({
  page,
  piAgentDir
}) => {
  const long = {
    tool: 'ask_user',
    input: {
      questions: [
        {
          title: '长问题'.repeat(400),
          options: Array.from({ length: 25 }, (_, i) => ({ label: '选项' + i + 'x'.repeat(390) }))
        }
      ]
    }
  }
  const { provider, requests } = await openStreamingProvider(piAgentDir, [long])
  try {
    await page.setViewportSize({ width: 900, height: 630 })
    await startQuestion(page)
    const panel = page.getByTestId('ask-user')
    await panel.press('z')
    await panel.getByTestId('ask-custom').fill('重载草稿')
    const before = await page.evaluate(() => window.piSwitch.agent.pendingQuestions())
    await page.reload()
    await expect(panel).toBeVisible()
    await expect(panel.getByRole('radio')).toHaveCount(26)
    const after = await page.evaluate(() => window.piSwitch.agent.pendingQuestions())
    expect(after.requests[0].requestId).toBe(before.requests[0].requestId)
    const body = panel.locator('.ask-body')
    expect(
      await body.evaluate(
        (el) => el.scrollHeight > el.clientHeight && el.scrollWidth === el.clientWidth
      )
    ).toBe(true)
    await expect(panel.getByTestId('ask-custom')).toHaveValue('重载草稿')
    await expect(panel.getByTestId('ask-submit')).toBeInViewport()
    await page.getByTestId('composer-abort').click()
    await expect(panel).toHaveCount(0)
    await expect(page.getByTestId('composer-abort')).toHaveCount(0)
    await expect(page.getByTestId('ask-history')).toHaveAttribute(
      'data-status',
      /cancelled|interrupted/
    )
    expect((await page.evaluate(() => window.piSwitch.agent.pendingQuestions())).requests).toEqual(
      []
    )
    expect(requests).toHaveLength(1)
  } finally {
    provider.closeAllConnections()
    provider.close()
  }
})

test('retains a free-text decision through native compaction and full history reload', async ({
  page,
  piAgentDir
}) => {
  fs.writeFileSync(
    path.join(piAgentDir, 'settings.json'),
    JSON.stringify({
      defaultProvider: 'fixture',
      defaultModel: 'fixture',
      compaction: { enabled: false, keepRecentTokens: 1024 },
      retry: { enabled: false }
    })
  )
  const decision = 'Keep both panels visible'
  const question = {
    tool: 'ask_user',
    input: { questions: [{ title: 'Which panels should remain visible?' }] }
  }
  const { provider, requests } = await openStreamingProvider(piAgentDir, [
    question,
    { text: 'Choice stored' },
    { text: 'Notes received' },
    { text: '## Goal\nAdjust panels.\n## Progress\nConfirmed user decision: ' + decision },
    { text: 'Task resumed' }
  ])
  try {
    await startQuestion(page)
    const panel = page.getByTestId('ask-user')
    const sessionId = await page.evaluate(
      async () => (await window.piSwitch.agent.pendingQuestions()).requests[0].sessionId
    )
    await expect(panel.getByRole('radio')).toHaveCount(1)
    await panel.getByRole('radio').click()
    await panel.getByTestId('ask-custom').fill(decision)
    await panel.getByTestId('ask-submit').click()
    const transcript = page.locator('.chat-scroller')
    await expect(transcript).toContainText('Choice stored')
    await expect(page.getByTestId('composer-abort')).toHaveCount(0)
    const editor = page.getByTestId('composer-editor')
    await editor.fill('Additional context. '.repeat(500))
    await editor.press('Enter')
    await expect(transcript).toContainText('Notes received')
    await expect(page.getByTestId('composer-abort')).toHaveCount(0)
    await page.evaluate((id) => window.piSwitch.agent.command(id, { type: 'compact' }), sessionId)
    const summaryRequest = JSON.stringify(requests[3]?.messages)
    expect(summaryRequest).toContain('Preserve confirmed ask_user answers')
    expect(summaryRequest).toContain(decision)
    await editor.fill('Continue')
    await editor.press('Enter')
    await expect(transcript).toContainText('Task resumed')
    expect(JSON.stringify(requests[4].messages)).toContain(decision)
    await page.reload()
    const history = await page.evaluate(
      (id) => window.piSwitch.sessions.viewFullHistory(id),
      sessionId
    )
    expect(JSON.stringify(history)).toContain(decision)
    expect(JSON.stringify(history)).toContain('ask_user')
    await expect(panel).toHaveCount(0)
    expect(requests).toHaveLength(5)
  } finally {
    provider.closeAllConnections()
    provider.close()
  }
})
