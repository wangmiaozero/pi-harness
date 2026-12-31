import type { Page } from '@playwright/test'

export const ask = {
  tool: 'ask_user',
  input: {
    questions: [
      {
        questionId: 'design',
        title: '你希望工作区采用哪种布局？',
        description: '选择最符合你日常使用习惯的方案。',
        options: [
          { optionId: 'compact', label: '紧凑布局', description: '缩小间距，同时查看更多内容' },
          { optionId: 'custom', label: '自定义' },
          { optionId: 'open', label: '舒展布局', description: '保留更多留白，便于阅读' },
          { optionId: 'duplicate', label: 'Other' }
        ]
      },
      {
        questionId: 'tools',
        title: '要在工具栏中保留哪些操作？',
        selectionMode: 'multiple',
        options: [
          { optionId: 'search', label: '搜索' },
          { optionId: 'export', label: '导出' }
        ]
      }
    ]
  }
}

export async function startQuestion(page: Page) {
  await page.evaluate(async () => {
    await window.piSwitch.models.list()
    await window.piSwitch.models.setActive({ providerKey: 'fixture', modelId: 'fixture' })
  })
  await page.locator('a[href="#/workspace"]').click()
  const editor = page.getByTestId('composer-editor')
  await editor.fill('帮我调整工作区布局')
  await editor.press('Enter')
  await page.getByTestId('ask-user').waitFor({ state: 'visible' })
}
