import { createRequire } from 'node:module'
import { _electron as electron } from '@playwright/test'
import { openOverflowPage } from './navigation'
import fs from 'node:fs/promises'
import path from 'node:path'
import { test, expect } from './fixtures'

test.describe('Agent settings', () => {
  test.use({ fakeAudio: true })
  test('shows seven destinations and preserves existing models and capabilities', async ({
    page
  }) => {
    await page.locator('a[href="#/settings"]').click()
    for (const section of [
      'ai',
      'voice',
      'shortcuts',
      'instructions',
      'mcp',
      'subagents',
      'remote'
    ])
      await expect(page.getByTestId(`settings-section-${section}`)).toBeVisible()
    const search = page.getByRole('textbox', { name: '搜索设置…' })
    await search.fill('MCP')
    await expect(page.getByTestId('settings-section-mcp')).toBeVisible()
    await expect(page.getByTestId('settings-section-ai')).toHaveCount(0)
    await search.fill('')
    for (const section of [
      'ai',
      'voice',
      'shortcuts',
      'instructions',
      'mcp',
      'subagents',
      'remote'
    ]) {
      await page.getByTestId(`settings-section-${section}`).click()
      await expect(page.getByTestId(`agent-settings-${section}`)).toBeVisible()
      await expect(page.locator('h1')).not.toContainText('agentSettings.')
      await expect(page.getByRole('alert')).toHaveCount(0)
    }
    await expect(page.getByTestId('settings-section-models')).toHaveCount(0)
    await page.locator('a[href="#/models"]').click()
    await expect(page.getByTestId('provider-tab-models')).toBeVisible()
    await page.locator('a[href="#/settings"]').click()
    await expect(page.getByTestId('settings-section-skills')).toHaveCount(0)
    await openOverflowPage(page, 'skills')
    await expect(page.locator('h1')).toContainText(/能力中心|Capabilities/)
  })
  test('saves native AI preferences, instructions and MCP lifecycle through the bridge', async ({
    page,
    piAgentDir
  }) => {
    await page.locator('a[href="#/settings"]').click()
    await page.getByTestId('settings-section-ai').click()
    const ai = page.getByTestId('agent-settings-ai')
    await ai.getByRole('combobox', { name: '默认思考级别' }).selectOption('high')
    await ai.getByRole('button', { name: '保存更改' }).click()
    await expect(ai.getByRole('status')).toContainText('更改已保存')
    expect(
      JSON.parse(await fs.readFile(path.join(piAgentDir, 'settings.json'), 'utf8'))
        .defaultThinkingLevel
    ).toBe('high')
    await page.getByTestId('settings-section-instructions').click()
    const instructions = page.getByTestId('agent-settings-instructions')
    await instructions
      .getByRole('textbox', { name: '指令', exact: true })
      .fill('Fixture instruction: keep responses concise.')
    await instructions.getByRole('button', { name: '保存更改' }).click()
    await expect(instructions.getByRole('status')).toContainText('更改已保存')
    expect(await fs.readFile(path.join(piAgentDir, 'AGENTS.md'), 'utf8')).toBe(
      'Fixture instruction: keep responses concise.'
    )
    await page.getByTestId('settings-section-mcp').click()
    await page.getByRole('button', { name: '自定义 MCP' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox', { name: '名称', exact: true }).fill('fixture-server')
    await dialog.getByRole('textbox', { name: '可执行文件' }).fill('node')
    await dialog.getByRole('textbox', { name: '参数（每行一个）' }).fill('fixture.mjs')
    await dialog.getByRole('button', { name: '保存更改' }).click()
    const row = page.getByTestId('mcp-server-fixture-server')
    await expect(row).toBeVisible()
    await expect(row.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
    await row.getByRole('switch').click()
    await page
      .getByRole('dialog', { name: '启用服务' })
      .getByRole('button', { name: '启用服务' })
      .click()
    await expect(row.getByRole('switch')).toHaveAttribute('aria-checked', 'true')
    await row.getByRole('switch').click()
    await expect(row.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
    const mcp = JSON.parse(await fs.readFile(path.join(piAgentDir, 'mcp.json'), 'utf8'))
    expect(mcp.mcpServers['fixture-server']).toMatchObject({
      command: 'node',
      args: ['fixture.mjs'],
      enabled: false
    })
    await row.getByRole('button', { name: '编辑 fixture-server' }).click()
    await dialog.getByRole('textbox', { name: '描述', exact: true }).fill('Fixture MCP server')
    await dialog.getByRole('button', { name: '保存更改' }).click()
    await expect(row).toContainText('Fixture MCP server')
    if (process.env.PI_HARNESS_DESIGN_QA_DIR)
      await page.screenshot({
        path: path.join(process.env.PI_HARNESS_DESIGN_QA_DIR, 'agent-settings-mcp.png')
      })
    await row.getByRole('button', { name: '移除 fixture-server' }).click()
    await page
      .getByRole('dialog', { name: '移除此项？' })
      .getByRole('button', { name: '移除', exact: true })
      .click()
    await expect(row).toHaveCount(0)
  })
  test('imports custom MCP safely and tests only the confirmed local server', async ({
    page,
    electronApp,
    workspaceRoot,
    piAgentDir
  }) => {
    const script = path.join(workspaceRoot, 'probe.mjs')
    const calls = path.join(workspaceRoot, 'probe.log')
    await fs.writeFile(
      script,
      `import fs from 'node:fs';import readline from 'node:readline';
      const log=value=>fs.appendFileSync(${JSON.stringify(calls)},value+'\\n')
      log(process.cwd())
      readline.createInterface({input:process.stdin}).on('line',line=>{
        const q=JSON.parse(line);log(q.method);if(q.id===undefined)return
        const result=q.method==='initialize'?{protocolVersion:q.params.protocolVersion,serverInfo:{name:'fixture',version:'1'},capabilities:{tools:{}}}:{tools:[{name:'read_fixture',inputSchema:{type:'object'}}]}
        process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:q.id,result})+'\\n')
      })`
    )
    await page.locator('a[href="#/settings"]').click()
    await page.getByTestId('settings-section-mcp').click()
    const add = page.getByRole('button', { name: '自定义 MCP' })
    await add.click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('名称', { exact: true }).fill('remote-fixture')
    await dialog.getByLabel('连接方式').selectOption('http')
    await dialog.getByLabel('服务器地址').fill('http://127.0.0.1:8765/mcp')
    await dialog
      .getByLabel('请求头（JSON）')
      .fill(JSON.stringify({ Authorization: 'Bearer ${FIXTURE_API_KEY}' }))
    await dialog.getByRole('button', { name: '保存更改' }).click()
    const remote = page.getByTestId('mcp-server-remote-fixture')
    await expect(remote).toContainText('用户自定义')
    await expect(remote.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
    await remote.getByRole('button', { name: '导出 JSON remote-fixture' }).click()
    await expect(dialog.getByRole('textbox')).not.toHaveValue(/Authorization|FIXTURE_API_KEY/)
    await dialog.getByRole('button').first().click()
    await expect(dialog).toHaveCount(0)
    await remote.getByRole('button', { name: '复制配置 remote-fixture' }).click()
    await expect(dialog.getByLabel('名称', { exact: true })).toHaveValue('remote-fixture-copy')
    await expect(dialog.getByLabel('服务器地址')).toHaveValue('http://127.0.0.1:8765/mcp')
    await dialog.getByRole('button', { name: '保存更改' }).click()
    const copy = page.getByTestId('mcp-server-remote-fixture-copy')
    await expect(copy.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
    await add.click()
    await dialog.getByRole('button', { name: 'JSON', exact: true }).click()
    await dialog.getByTestId('mcp-json').fill(
      JSON.stringify({
        mcpServers: {
          'local-probe': { command: 'node', args: [script], enabled: true },
          another: { url: 'https://example.com/mcp' },
          'remote-fixture': { command: 'must-not-overwrite' }
        }
      })
    )
    await dialog.getByRole('button', { name: '校验并预览' }).click()
    await expect(dialog.getByRole('checkbox', { name: 'remote-fixture' })).not.toBeChecked()
    const another = dialog.getByRole('checkbox', { name: 'another' })
    await expect(another).toHaveCSS('appearance', 'auto')
    await another.uncheck()
    await expect(dialog.getByRole('button', { name: '导入所选服务 (1)' })).toBeEnabled()
    await another.check()
    await dialog.getByRole('button', { name: '导入所选服务 (2)' }).click()
    const local = page.getByTestId('mcp-server-local-probe')
    await expect(local).toContainText('外部导入')
    await expect(page.getByTestId('mcp-server-another')).toBeVisible()
    const file = path.join(piAgentDir, 'mcp.json')
    const original = await fs.readFile(file, 'utf8')
    const data = JSON.parse(original).mcpServers
    expect(data['remote-fixture'].url).toBe('http://127.0.0.1:8765/mcp')
    expect(data['local-probe'].enabled).toBe(false)
    await expect(fs.stat(calls)).rejects.toMatchObject({ code: 'ENOENT' })
    await electronApp.evaluate(({ dialog }, file) => {
      dialog.showMessageBox = async (...args: unknown[]) => {
        const detail = (args.at(-1) as { detail: string }).detail
        const shown = JSON.parse(detail)
        return {
          response: shown.command === 'node' && shown.args[0] === file ? 1 : 0,
          checkboxChecked: false
        }
      }
    }, script)
    await local.getByRole('button', { name: '测试连接 local-probe' }).click()
    await expect(dialog).toContainText('read_fixture')
    const [cwd, ...methods] = (await fs.readFile(calls, 'utf8')).trim().split('\n')
    expect(cwd).not.toBe(workspaceRoot)
    expect(methods).toEqual(['initialize', 'notifications/initialized', 'tools/list'])
    expect(await fs.readFile(file, 'utf8')).toBe(original)
    await dialog.getByRole('button', { name: '关闭', exact: true }).last().click()
    await page.getByTestId('mcp-source').selectOption('external')
    await expect(remote).toHaveCount(0)
    await expect(local).toBeVisible()
    await add.click()
    await dialog.getByRole('button', { name: 'JSON', exact: true }).click()
    await dialog
      .getByTestId('mcp-json')
      .fill(JSON.stringify({ servers: { 'remote-fixture-copy': { command: 'replacement' } } }))
    await dialog.getByRole('button', { name: '校验并预览' }).click()
    await dialog.getByRole('checkbox', { name: '确认覆盖' }).check()
    await dialog.getByRole('button', { name: '导入所选服务 (1)' }).click()
    const confirmation = page.getByRole('dialog', { name: '确认覆盖' })
    await expect(confirmation).toContainText('remote-fixture-copy')
    expect(await fs.readFile(file, 'utf8')).toBe(original)
    await confirmation.getByRole('button', { name: '确认覆盖' }).click()
    await expect(copy).toContainText('replacement')
    await expect(copy).toContainText('外部导入')
    expect(
      JSON.parse(await fs.readFile(file, 'utf8')).mcpServers['remote-fixture-copy'].headers
    ).toBeUndefined()
  })
  test('restores a scanned MCP and its source after restarting Electron', async ({
    piAgentDir,
    testUserData
  }) => {
    const home = path.join(testUserData, 'scan-home')
    await fs.mkdir(path.join(home, '.cursor'), { recursive: true })
    await fs.writeFile(
      path.join(home, '.cursor', 'mcp.json'),
      JSON.stringify({
        mcpServers: {
          fromScanner: {
            command: 'fixture-not-started',
            args: ['--read-only'],
            env: { KEY: '${TEST_KEY}' }
          }
        }
      })
    )
    const executable = process.env.PI_HARNESS_E2E_EXECUTABLE
    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    async function launch() {
      return electron.launch({
        executablePath: executable || (createRequire(import.meta.url)('electron') as string),
        args: executable ? [] : [path.resolve('out/main/index.js')],
        env: {
          ...env,
          HOME: home,
          USERPROFILE: home,
          PI_HARNESS_AGENT_MODE: process.env.PI_HARNESS_E2E_AGENT_MODE ?? 'sdk',
          PI_HARNESS_USER_DATA: testUserData,
          PI_HARNESS_PI_CONFIG_DIR: piAgentDir,
          PI_CODING_AGENT_DIR: piAgentDir,
          PI_HARNESS_PI_CLI_PATH: path.join(testUserData, 'missing-pi-cli'),
          PI_HARNESS_DISABLE_ACCOUNT_DISCOVERY: '1',
          PI_HARNESS_SESSION_HOME: path.join(testUserData, 'history-home'),
          PI_HARNESS_SEASONAL_DATE: '2026-06-01',
          PI_HARNESS_STARTUP: 'legacy'
        }
      })
    }
    for (const first of [true, false]) {
      const app = await launch()
      try {
        const page = await app.firstWindow()
        await page.locator('a[href="#/settings"]').click()
        await page.getByTestId('settings-section-mcp').click()
        if (first) {
          await page.getByRole('button', { name: '从其他工具扫描' }).click()
          const results = page.getByTestId('mcp-scan-results')
          await expect(results).toContainText('fromScanner')
          await results.getByRole('button', { name: '预览导入' }).click()
          await page
            .getByRole('dialog', { name: '自定义 MCP' })
            .getByRole('button', { name: '保存更改' })
            .click()
        }
        const row = page.getByTestId('mcp-server-fromScanner')
        await expect(row).toContainText('外部导入')
        await expect(row.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
      } finally {
        await app.close()
      }
    }
  })
  test('edits subagents and records an effective shortcut', async ({ page }) => {
    await page.locator('a[href="#/settings"]').click()
    await page.getByTestId('settings-section-subagents').click()
    await page.getByRole('button', { name: '新建子智能体' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox', { name: '名称', exact: true }).fill('Fixture reviewer')
    await dialog.getByRole('textbox', { name: '角色', exact: true }).fill('reviewer')
    await dialog
      .getByRole('textbox', { name: '指令', exact: true })
      .fill('Review changes and report actionable issues.')
    await dialog.getByRole('button', { name: '保存更改' }).click()
    const row = page.getByTestId('subagent-Fixture reviewer')
    await expect(row).toBeVisible()
    await row.getByRole('button', { name: '编辑 Fixture reviewer' }).click()
    await expect(dialog.getByRole('textbox', { name: '指令', exact: true })).toHaveValue(
      'Review changes and report actionable issues.'
    )
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    if (process.env.PI_HARNESS_DESIGN_QA_DIR)
      await page.screenshot({
        path: path.join(process.env.PI_HARNESS_DESIGN_QA_DIR, 'agent-settings-subagents.png')
      })
    await page.getByTestId('settings-section-shortcuts').click()
    await page.getByRole('button', { name: '录制快捷键 打开设置' }).click()
    await page.keyboard.press('Control+g')
    await expect(page.getByRole('status')).toContainText('更改已保存')
    await page.locator('a[href="#/models"]').click()
    await page.keyboard.press('Control+g')
    await expect(page.getByTestId('settings-layout')).toBeVisible()
    await page.getByTestId('settings-section-shortcuts').click()
    await expect(page.getByRole('button', { name: '录制快捷键 打开设置' })).toContainText('CTRL G')
  })
  test('loads the microphone worklet under the desktop content policy and releases capture', async ({
    page
  }) => {
    const assets = await fs.readdir(path.resolve('out/renderer/assets'))
    const worklet = assets.find((file) => /^pcm-capture-.*\.js$/.test(file))
    expect(worklet).toBeTruthy()
    const result = await page.evaluate(async (worklet) => {
      const timeout = <T>(promise: Promise<T>, label: string): Promise<T> =>
        Promise.race([
          promise,
          new Promise<T>((_resolve, reject) =>
            setTimeout(() => reject(new Error(`Timed out: ${label}`)), 12000)
          )
        ])
      const api = window.piSwitch!.agentSettings.voice
      const settings = await timeout(api.get(), 'read settings')
      await timeout(
        api.save({
          enabled: true,
          endpoint: settings.endpoint,
          model: settings.model,
          voice: settings.voice,
          profile: settings.profile
        }),
        'save settings'
      )
      const id = await timeout(api.prepare(), 'prepare capture')
      const media = await timeout(
        navigator.mediaDevices.getUserMedia({ audio: true, video: false }),
        'request virtual microphone'
      )
      const context = new AudioContext({ sampleRate: 24000 })
      try {
        await timeout(
          context.audioWorklet.addModule(
            new URL(`./assets/${worklet}`, window.location.href.split('#')[0]).href
          ),
          'load worklet'
        )
        await timeout(context.resume(), 'resume context')
        const capture = new AudioWorkletNode(context, 'harness-pcm-capture')
        const input = context.createMediaStreamSource(media)
        const bytes = await new Promise<number>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('No PCM frame captured')), 10000)
          capture.port.onmessage = (event) => {
            clearTimeout(timer)
            resolve(event.data.byteLength)
          }
          input.connect(capture)
          capture.connect(context.destination)
        })
        return { bytes, sampleRate: context.sampleRate }
      } finally {
        media.getTracks().forEach((track) => track.stop())
        await timeout(context.close(), 'close context')
        await api.stop(id)
      }
    }, worklet!)
    expect(result).toEqual({ bytes: 4096, sampleRate: 24000 })
  })
  test('shows voice and remote connection setup, rejects invalid remote addresses', async ({
    page
  }) => {
    await page.locator('a[href="#/settings"]').click()
    await page.getByTestId('settings-section-voice').click()
    const voice = page.getByTestId('agent-settings-voice')
    await expect(voice.getByRole('button', { name: '开始语音通话' })).toBeDisabled()
    await expect(voice.getByRole('textbox', { name: '语音模型' })).toHaveValue('gpt-realtime')
    if (process.env.PI_HARNESS_DESIGN_QA_DIR)
      await page.screenshot({
        path: path.join(process.env.PI_HARNESS_DESIGN_QA_DIR, 'agent-settings-voice.png')
      })
    await page.getByTestId('settings-section-remote').click()
    await page.getByRole('button', { name: '配对主机' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox', { name: '主机名称' }).fill('Fixture')
    await dialog
      .getByRole('textbox', { name: 'pi-host WebSocket 地址' })
      .fill('ws://outside.test/v1/racp/ws')
    await dialog.getByLabel('配对令牌或设备令牌').fill('ppt1.fixture')
    await dialog.getByRole('button', { name: '配对主机', exact: true }).click()
    await expect(dialog.getByRole('alert')).toBeVisible()
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
  })
})
