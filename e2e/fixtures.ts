import { execFileSync } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { redactSecretText } from '../src/main/services/logger'
import {
  installChristmasThemeFixture,
  installPetFixtures,
  installThemeFixtures
} from './installed-packs'
import { IPC_INVOKE } from '../src/shared/ipc/channels'
import type { StartupScheme } from '../src/shared/startup-selection'
import type { AgentStateSnapshot, StartAgentSessionInput } from '../src/shared/types/workspace'
import {
  test as base,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Page
} from '@playwright/test'

const require = createRequire(import.meta.url)
const electronBinary = require('electron') as string
const packagedExecutable = process.env.PI_HARNESS_E2E_EXECUTABLE

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const mainJs = path.join(root, 'out/main/index.js')
const fixturesPi = path.join(root, 'fixtures/mock-pi')
const capabilityFixtures = path.join(root, 'fixtures/capabilities')
const startupProfiles = new WeakMap<ElectronApplication, { started: number; launchMs: number }>()

function isMainRenderer(page: Page): boolean {
  const url = page.url()
  return Boolean(url) && url !== 'about:blank' && !url.includes('overlay.html')
}

async function waitForMainWindow(electronApp: ElectronApplication): Promise<Page> {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    const existing = electronApp.windows().find(isMainRenderer)
    if (existing) return existing
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error('Pi-Harness main window did not appear')
}

type Fixtures = {
  freeModelsTest: string
  fakeAudio: boolean
  isolateSystemRuntime: boolean
  themePacks: boolean
  christmasTheme: boolean
  petPacks: boolean
  seasonalDate: string
  startupBranch: StartupScheme
  waitForStartup: boolean
  electronApp: ElectronApplication
  page: Page
  workspaceRoot: string
  testUserData: string
  piAgentDir: string
  startupMetrics: { launchMs: number; readyMs: number }
}

export const test = base.extend<Fixtures>({
  freeModelsTest: ['off', { option: true }],
  isolateSystemRuntime: [false, { option: true }],
  fakeAudio: [false, { option: true }],
  themePacks: [false, { option: true }],
  christmasTheme: [false, { option: true }],
  petPacks: [false, { option: true }],
  // Use an off-season date unless the case explicitly exercises a seasonal invitation.
  seasonalDate: [process.env.PI_HARNESS_SEASONAL_DATE ?? '2026-06-01', { option: true }],
  startupBranch: ['legacy', { option: true }],
  waitForStartup: [true, { option: true }],
  workspaceRoot: async ({}, use) => {
    const workspaceRoot = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'pi-harness-e2e-workspace-'))
    )
    await use(workspaceRoot)
    fs.rmSync(workspaceRoot, { recursive: true, force: true })
  },
  testUserData: async ({ themePacks, christmasTheme, petPacks }, use) => {
    const userData = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pi-harness-e2e-')))
    fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ language: 'zh-CN' }))
    if (themePacks) installThemeFixtures(userData)
    if (christmasTheme) installChristmasThemeFixture(userData)
    if (petPacks) installPetFixtures(userData)
    // Packaged builds schedule an update check during startup. Disable it before
    // launch so a slow window cannot race the test's local network fixtures.
    const updates = path.join(userData, 'updates')
    fs.mkdirSync(updates)
    fs.writeFileSync(
      path.join(updates, 'preferences.json'),
      JSON.stringify({ autoCheck: false, autoDownload: false })
    )
    await use(userData)
    fs.rmSync(userData, { recursive: true, force: true })
  },
  piAgentDir: async ({ testUserData }, use) => {
    const isolatedPi = path.join(testUserData, 'mock-pi')
    fs.cpSync(fixturesPi, isolatedPi, { recursive: true })
    await use(isolatedPi)
  },
  electronApp: async (
    {
      workspaceRoot,
      testUserData,
      piAgentDir,
      isolateSystemRuntime,
      fakeAudio,
      freeModelsTest,
      seasonalDate,
      startupBranch
    },
    use,
    testInfo
  ) => {
    if (!packagedExecutable && !fs.existsSync(mainJs)) {
      throw new Error('out/main/index.js missing — run `pnpm compile` before e2e')
    }
    fs.writeFileSync(
      path.join(testUserData, 'authorized-roots.json'),
      `${JSON.stringify({ roots: [path.join(root, 'fixtures'), workspaceRoot] }, null, 2)}\n`
    )
    const { ELECTRON_RUN_AS_NODE: _runAsNode, ...restEnv } = process.env
    void _runAsNode
    const launchEnvironment = { ...restEnv }
    if (isolateSystemRuntime && process.platform !== 'win32') {
      // Probe the test runner's actual Node, independent of the developer's login profiles.
      const shell = path.join(testUserData, 'runtime-shell')
      fs.writeFileSync(shell, '#!/bin/sh\nexec /bin/sh -c "$2"\n', { mode: 0o755 })
      launchEnvironment.SHELL = shell
    }
    if (process.env.PI_HARNESS_E2E_EMPTY_PATH === '1') {
      for (const key of Object.keys(launchEnvironment))
        if (key.toLowerCase() === 'path') delete launchEnvironment[key]
      const toolBin = path.join(testUserData, 'system-tools')
      fs.mkdirSync(toolBin)
      const directories = [toolBin]
      if (process.platform === 'win32') {
        const systemDirectory = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')
        directories.push(systemDirectory)
        const git = execFileSync(path.join(systemDirectory, 'where.exe'), ['git'], {
          encoding: 'utf8'
        })
          .trim()
          .split(/\r?\n/)[0]
        if (git) directories.push(path.dirname(git))
      } else {
        for (const [name, file] of [
          ['git', '/usr/bin/git'],
          ['sh', '/bin/sh'],
          ['env', '/usr/bin/env']
        ]) {
          if (fs.existsSync(file)) fs.symlinkSync(file, path.join(toolBin, name))
        }
      }
      for (const directory of directories) {
        for (const name of [
          'node',
          'node.exe',
          'node.cmd',
          'npm',
          'npm.cmd',
          'npx',
          'npx.cmd',
          'pi',
          'pi.exe',
          'pi.cmd'
        ]) {
          if (fs.existsSync(path.join(directory, name)))
            throw new Error(`Isolated test PATH unexpectedly contains ${name}`)
        }
      }
      launchEnvironment.PATH = directories.join(path.delimiter)
    }
    const started = performance.now()
    const app = await electron.launch({
      executablePath: packagedExecutable || electronBinary,
      args: [
        ...(packagedExecutable ? [] : [mainJs]),
        ...(fakeAudio ? ['--use-fake-device-for-media-stream'] : [])
      ],
      env: {
        ...launchEnvironment,
        ELECTRON_RUN_AS_NODE: undefined,
        PI_HARNESS_AGENT_MODE: process.env.PI_HARNESS_E2E_AGENT_MODE ?? 'sdk',
        PI_HARNESS_PI_CLI_PATH: path.join(testUserData, 'missing-pi-cli'),
        PI_HARNESS_PI_CONFIG_DIR: piAgentDir,
        PI_CODING_AGENT_DIR: piAgentDir,
        PI_HARNESS_USER_DATA: testUserData,
        PI_HARNESS_STARTUP_TEST: '1',
        PI_HARNESS_STARTUP: startupBranch,
        PI_HARNESS_SEASONAL_DATE: seasonalDate,
        PI_HARNESS_DISABLE_ACCOUNT_DISCOVERY: '1',
        PI_HARNESS_FREE_MODELS_TEST: freeModelsTest,
        PI_HARNESS_SESSION_HOME: path.join(testUserData, 'history-home'),
        PI_HARNESS_CAPABILITY_FIXTURES_DIR: capabilityFixtures,
        PI_HARNESS_BUILTIN_SKILLS_DIR: path.join(root, 'resources', 'builtin-skills')
      },
      timeout: 60_000
    })
    startupProfiles.set(app, { started, launchMs: performance.now() - started })
    let applicationLog = ''
    const capture = (chunk: Buffer) => {
      applicationLog = (applicationLog + chunk.toString('utf8')).slice(-1024 * 1024)
    }
    const child = app.process()
    child.stdout?.on('data', capture)
    child.stderr?.on('data', capture)
    await use(app)
    await app.close().catch(() => undefined)
    child.stdout?.off('data', capture)
    child.stderr?.off('data', capture)
    if (testInfo.status !== testInfo.expectedStatus) {
      const file = testInfo.outputPath('application.log')
      fs.writeFileSync(file, redactSecretText(applicationLog))
      await testInfo.attach('application log', { path: file, contentType: 'text/plain' })
    }
  },
  page: async ({ electronApp, waitForStartup }, use) => {
    const page = await waitForMainWindow(electronApp)
    await page.waitForLoadState('domcontentloaded')
    if (waitForStartup) {
      await expect(page.getByTestId('startup-animation')).toBeHidden({ timeout: 12_000 })
    }
    if (packagedExecutable && process.platform === 'darwin' && process.arch === 'x64') {
      await page.addLocatorHandler(page.getByTestId('intel-mac-notice'), async () => {
        await page.getByTestId('intel-mac-acknowledge').click()
      })
    }
    await use(page)
  },
  startupMetrics: async ({ electronApp, page }, use) => {
    void page
    const profile = startupProfiles.get(electronApp)!
    await use({ launchMs: profile.launchMs, readyMs: performance.now() - profile.started })
  }
})

export { expect }

export async function startFixtureSession(page: Page, input: StartAgentSessionInput) {
  return page.evaluate(async (input) => {
    try {
      return await window.piSwitch.agent.start(input)
    } catch (error) {
      throw new Error(JSON.stringify(error), { cause: error })
    }
  }, input)
}

export async function mockSessionContextUsage(electronApp: ElectronApplication, sessionId: string) {
  const snapshot: AgentStateSnapshot = {
    sessionId,
    sessionFile: '',
    status: 'idle',
    isStreaming: false,
    isPromptRunning: false,
    isBashRunning: false,
    isCompacting: false,
    autoCompactionEnabled: true,
    thinkingLevel: 'off',
    contextUsage: { tokens: 3400, contextWindow: 10000, percent: 34 },
    pendingMessageCount: 0,
    queuedMessages: { steering: [], followUp: [] }
  }
  await electronApp.evaluate(
    ({ ipcMain }, { stateChannel, commandChannel, snapshot }) => {
      const handlers = (
        ipcMain as unknown as {
          _invokeHandlers: Map<string, (...args: unknown[]) => unknown>
        }
      )._invokeHandlers
      const originalState = handlers.get(stateChannel)!
      const originalCommand = handlers.get(commandChannel)!
      ipcMain.removeHandler(stateChannel)
      ipcMain.handle(stateChannel, (event, id: unknown) =>
        id === snapshot.sessionId ? { ok: true, data: snapshot } : originalState(event, id)
      )
      // Reading tools or stats normally opens the Pi runtime. Keep this snapshot
      // independent of the startup events emitted during a real session restore.
      ipcMain.removeHandler(commandChannel)
      ipcMain.handle(commandChannel, (event, input: unknown) => {
        const command = input as { sessionId?: string; type?: string } | null
        if (command?.sessionId === snapshot.sessionId) {
          if (command.type === 'get_tools') return { ok: true, data: [] }
          if (command.type === 'get_session_stats') return { ok: true, data: {} }
        }
        return originalCommand(event, input)
      })
    },
    { stateChannel: IPC_INVOKE.agentState, commandChannel: IPC_INVOKE.agentCommand, snapshot }
  )
}
