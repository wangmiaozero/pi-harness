import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

function runtimeSources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return runtimeSources(path)
    return /\.(?:ts|vue)$/.test(entry.name) && !entry.name.endsWith('.test.ts') ? [path] : []
  })
}

describe('desktop-only runtime', () => {
  it('limits external links and system settings to audited destinations', () => {
    const sourcePaths = runtimeSources(join(process.cwd(), 'src'))
    // Only `shell.openExternal` call sites are restricted: renderer and
    // preload may reference the bridged `system.openExternal` API, but the
    // actual shell invocation must stay inside the audited Main files.
    const externalCallSites = sourcePaths.filter((path) =>
      /\bshell\.openExternal\b/.test(readFileSync(path, 'utf8'))
    )
    const sources = sourcePaths.map((path) => readFileSync(path, 'utf8')).join('\n')
    const registerSource = readFileSync(join(process.cwd(), 'src/main/ipc/register.ts'), 'utf8')
    const installConstants = readFileSync(
      join(process.cwd(), 'src/shared/constants/pi-install.ts'),
      'utf8'
    )
    const updaterSource = readFileSync(join(process.cwd(), 'src/main/updater/index.ts'), 'utf8')

    const skyDesktop = join(process.cwd(), 'src/main/skydive/desktop.ts')
    const skyLauncher = join(process.cwd(), 'src/main/skydive/launcher.ts')
    expect(externalCallSites).toEqual([
      join(process.cwd(), 'src/main/ipc/register.ts'),
      skyDesktop,
      skyLauncher,
      join(process.cwd(), 'src/main/updater/index.ts')
    ])
    const launcher = readFileSync(skyLauncher, 'utf8')
    expect(launcher.match(/\bshell\.openExternal\b/g)).toHaveLength(2)
    expect(launcher).toContain("new URL('https://www.google.com/search')")
    expect(launcher).toContain("url.searchParams.set('q', name)")
    expect(launcher).toContain('shell.openExternal(url.href)')
    expect(launcher).toContain('shell.openExternal(target)')
    const skySource = readFileSync(skyDesktop, 'utf8')
    expect(skySource.match(/\bshell\.openExternal\b/g)).toHaveLength(1)
    expect(skySource).toMatch(
      /shell\.openExternal\(\s*'x-apple\.systempreferences:com\.apple\.preference\.security\?' \+ privacyPanes\[target\]\s*\)/
    )
    expect(skySource).toMatch(
      /const privacyPanes = \{\s*accessibility: 'Privacy_Accessibility',\s*screen: 'Privacy_ScreenCapture',\s*microphone: 'Privacy_Microphone'\s*\} as const/
    )
    expect(registerSource.match(/\bshell\.openExternal\b/g)).toHaveLength(5)
    expect(registerSource).toContain('(authorizationUrl) => shell.openExternal(authorizationUrl)')
    const chatGpt = readFileSync(
      join(process.cwd(), 'src/main/services/chatgpt-accounts.ts'),
      'utf8'
    )
    expect(chatGpt).toContain("const origin = 'https://auth.openai.com'")
    expect(chatGpt).toContain("url.pathname !== '/api/accounts/authorize'")
    expect(registerSource).toContain('shell.openExternal(NODE_DOWNLOAD_URL)')
    expect(registerSource).toContain('shell.openExternal(definition.sourceUrl)')
    expect(registerSource).toContain('shell.openExternal(PROJECT_LINK_URLS[target])')
    expect(registerSource).toContain("definition?.sourceUrl?.startsWith('https://github.com/')")
    expect(installConstants).toContain("NODE_DOWNLOAD_URL = 'https://nodejs.org/en/download'")
    expect(updaterSource.match(/\bopenExternal\b/g)).toHaveLength(1)
    expect(updaterSource).toContain('shell.openExternal(LATEST_RELEASE_URL)')
    const providerSource = readFileSync(
      join(process.cwd(), 'src/main/updater/update-provider.ts'),
      'utf8'
    )
    expect(providerSource).toContain(
      "RELEASE_PAGE = 'https://github.com/wangmiaozero/pi-harness/releases/latest'"
    )
    expect(updaterSource).toContain('RELEASE_PAGE as LATEST_RELEASE_URL')
    expect(registerSource).toContain(
      "parseInput(noArgsSchema, args, 'Unexpected update arguments')"
    )
    expect(sources).not.toMatch(/\bwindow\.open\b/)
    expect(sources).not.toMatch(/updater:open-releases/)
  })

  it('denies renderer attempts to create a new window', () => {
    const guard = readFileSync(join(process.cwd(), 'src/main/window/renderer-guards.ts'), 'utf8')
    const mainWindow = readFileSync(join(process.cwd(), 'src/main/window/create-window.ts'), 'utf8')
    const overlay = readFileSync(
      join(process.cwd(), 'src/main/window/screen-motion-overlay.ts'),
      'utf8'
    )

    expect(guard).toContain("setWindowOpenHandler(() => ({ action: 'deny' }))")
    expect(mainWindow).toContain('attachRendererGuards(')
    expect(overlay).toContain('attachRendererGuards(')
  })

  it('keeps the screen-motion overlay preload listen-only', () => {
    const source = readFileSync(join(process.cwd(), 'src/preload/overlay.ts'), 'utf8')

    expect(source).not.toMatch(/ipcRenderer\.invoke/)
    expect(source).toContain('onActive')
    expect(source).toContain('OVERLAY_API_NAMESPACE')
    expect(source).not.toContain('IPC_INVOKE')
  })
})
