// @vitest-environment node
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { afterEach, expect, it, vi } from 'vitest'
import { signingFixture } from './security/signing-fixture'
import { ReleaseProvider } from './update-provider'
import { UpdateDownload } from './update-download'
import { UpdateManager } from './update-manager'
import * as capabilities from './update-capabilities'
import { createVerifiedNsisClass, installVerifiedUpdate } from './update-installer'
import { UpdateError } from './update-error'
import { selectInstaller, verifiedManifest } from './security/manifest.mjs'
import type { UpdateStatus } from '@shared/update'
const { validatedUpgradeEvidence, installCapability } = capabilities
const temporary: string[] = []
afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  for (const dir of temporary.splice(0)) await fs.rm(dir, { recursive: true, force: true })
})
async function setup(
  platform = 'darwin',
  arch = 'arm64',
  variant = 'standard',
  mode: 'manual' | 'download' | 'automatic' = 'manual'
) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'update-manager-'))
  temporary.push(directory)
  const f = signingFixture(
    '2.2.2',
    'revision',
    platform === 'darwin' && arch === 'x64' ? ['darwin-x64'] : []
  )
  Object.assign(f.manifest, {
    releaseNotes: '### Fixed\n- Safe update <script>not executable</script>'
  })
  const bytes = f.encode(),
    signature = f.seal(bytes)
  const files = new Map<string, Buffer>([
    ['checksums.json', bytes],
    ['checksums.json.sig', signature],
    ...f.manifest.artifacts.map((i) => [i.file, f.payload] as [string, Buffer])
  ])
  const fetcher = vi.fn(async (url: string, _init?: RequestInit): Promise<Response> => {
    if (url.endsWith('/releases/latest'))
      return new Response(JSON.stringify({ tag_name: 'v2.2.2', draft: false, prerelease: false }))
    const bytes = files.get(new URL(url).pathname.split('/').pop()!)
    return bytes ? new Response(new Uint8Array(bytes)) : new Response(null, { status: 404 })
  })
  const options = {
    currentVersion: '2.2.1',
    platform,
    arch,
    variant,
    packaged: true,
    mode,
    directory,
    provider: new ReleaseProvider({ fetcher, platform, arch, variant, trust: f.trust }),
    downloader: new UpdateDownload({ directory: path.join(directory, 'downloads'), fetcher }),
    reveal: vi.fn(),
    install: vi.fn(),
    healthCheck: vi.fn(async () => {})
  }
  const manager = new UpdateManager(options)
  const states: UpdateStatus[] = []
  manager.onState((s) => states.push(s.status))
  return { f, files, fetcher, options, manager, states, bytes, signature, directory }
}
it.each([
  ['darwin', 'arm64', 'standard'],
  ['darwin', 'x64', 'standard'],
  ['win32', 'x64', 'standard'],
  ['linux', 'x64', 'standard']
])(
  'authenticates %s %s %s before download and exposes a verified manual installer',
  async (platform, arch, variant) => {
    const { manager, options, fetcher, states } = await setup(platform, arch, variant)
    expect(await manager.check()).toMatchObject({
      status: 'available',
      signature: 'verified',
      downloaded: false,
      totalBytes: 17
    })
    expect(fetcher.mock.calls.some(([url]) => /\.(dmg|exe|AppImage)$/.test(url))).toBe(false)
    const result = await manager.download()
    expect(result).toMatchObject({
      status: 'manual_fallback',
      integrity: 'verified',
      signature: 'verified',
      downloaded: true,
      canInstall: false,
      readiness: 'DOWNLOAD_VERIFIED',
      downloadProgress: 100
    })
    expect(states).toContain('verifying')
    await manager.reveal()
    expect(options.reveal).toHaveBeenCalledOnce()
    await expect(manager.install()).rejects.toMatchObject({ reason: 'INSTALL_UNVERIFIED' })
    manager.defer()
    expect(options.install).not.toHaveBeenCalled()
  }
)
it.each([
  'signature',
  'manifest',
  'wrong-key',
  'wrong-version',
  'arch',
  'variant',
  'tampered',
  'rollback'
])('refuses %s before fetching an installer', async (mode) => {
  const { manager, files, fetcher, f, options } = await setup()
  if (mode === 'signature') files.delete('checksums.json.sig')
  if (mode === 'manifest') files.delete('checksums.json')
  if (mode === 'wrong-key') files.set('checksums.json.sig', signingFixture('2.2.2').signature)
  if (mode === 'wrong-version') {
    f.manifest.version = '9.0.0'
    const b = f.encode()
    files.set('checksums.json', b)
    files.set('checksums.json.sig', f.seal(b))
  }
  if (mode === 'arch') options.arch = 'mips'
  if (mode === 'variant') options.variant = 'other'
  if (['arch', 'variant'].includes(mode))
    options.provider = new ReleaseProvider({
      fetcher,
      platform: options.platform,
      arch: options.arch,
      variant: options.variant,
      trust: f.trust
    })
  if (mode === 'tampered') files.set('checksums.json', Buffer.from('{}'))
  if (mode === 'rollback') options.currentVersion = '3.0.0'
  const instance = ['arch', 'variant', 'rollback'].includes(mode)
    ? new UpdateManager(options)
    : manager
  const state = await instance.check()
  expect(state.signature).not.toBe('verified')
  expect(state.canInstall).toBe(false)
  expect(fetcher.mock.calls.some(([url]) => url.endsWith('.dmg'))).toBe(false)
})
async function ready() {
  vi.spyOn(capabilities, 'installCapability').mockReturnValue({
    canInstall: true,
    readiness: 'AUTO_INSTALL_VERIFIED',
    format: 'dmg'
  })
  const fixture = await setup('darwin', 'arm64', 'standard', 'automatic')
  await fixture.manager.preferences({ autoCheck: true, autoDownload: true })
  expect(await fixture.manager.check()).toMatchObject({ status: 'ready_to_install', canInstall: true })
  return fixture
}

it.each(['applyInteractive', 'install', 'reveal'] as const)(
  '%s invalidates changed files, resumes checks and waits for explicit retry',
  async (action) => {
    const { manager, options, directory, fetcher, states } = await ready()
    await manager.reveal()
    const file = options.reveal.mock.calls[0][0]
    await fs.writeFile(file, 'corrupt')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    manager.start()
    try {
      if (action === 'reveal')
        await expect(manager.reveal()).rejects.toMatchObject({ reason: 'INTEGRITY_FAILED' })
      else await manager[action]()
      expect(options.install).not.toHaveBeenCalled()
      expect(options.reveal).toHaveBeenCalledOnce()
      await expect(manager.reveal()).rejects.toMatchObject({ reason: 'DOWNLOAD_REQUIRED' })
      expect(manager.snapshot()).toMatchObject({
        status: 'failed',
        downloaded: false,
        canInstall: false,
        integrity: 'invalid',
        downloadProgress: null,
        bytesPerSecond: 0,
        canResume: false,
        error: { code: 'INTEGRITY_FAILED' }
      })
      expect(vi.getTimerCount()).toBe(1)
      await expect(fs.access(path.join(directory, 'last-download.json'))).resolves.toBeUndefined()
      fetcher.mockClear()
      expect(await manager.check()).toMatchObject({ status: 'available', downloaded: false })
      expect(fetcher.mock.calls.some(([url]) => url.endsWith('/releases/latest'))).toBe(true)
      states.length = 0
      expect(await manager.retry()).toMatchObject({ downloaded: true, downloadProgress: 100 })
      expect(states.slice(0, 3)).toEqual(['downloading', 'verifying', 'downloading'])
    } finally {
      manager.stop()
    }
  }
)

it.each(['applyInteractive', 'install'] as const)('%s distinguishes read errors from launch failures', async (action) => {
  const { manager, options } = await ready()
  vi.spyOn(options.downloader, 'revalidate').mockRejectedValueOnce(new Error('EACCES'))
  await manager[action]()
  expect(options.install).not.toHaveBeenCalled()
  expect(manager.snapshot()).toMatchObject({
    status: 'failed',
    downloaded: false,
    integrity: 'unchecked'
  })
  await manager.retry()
  options.install.mockRejectedValueOnce(new Error('spawn'))
  await manager[action]()
  expect(manager.snapshot()).toMatchObject({
    status: 'manual_fallback',
    downloaded: true,
    integrity: 'verified',
    canInstall: false,
    error: { code: 'UPDATE_FAILED' }
  })
})

it.each(['applyInteractive', 'install'] as const)('%s rejects a changed installer after revalidation', async (action) => {
  const { manager, options, directory } = await ready()
  options.install.mockImplementation(async (candidate, file, mode) => {
    await fs.writeFile(file, 'changed')
    await installVerifiedUpdate({
      ...options,
      candidate,
      file,
      ...mode,
      journal: path.join(directory, 'upgrade.json'),
      relaunch: vi.fn(),
      quit: vi.fn()
    })
  })
  await manager[action]()
  expect(manager.snapshot()).toMatchObject({
    status: 'failed',
    downloaded: false,
    integrity: 'invalid',
    error: { code: 'INTEGRITY_FAILED' }
  })
})

it('preserves EACCES from UpdateDownload.revalidate as unchecked instead of integrity failure', async () => {
  const { manager, options } = await ready()
  await manager.reveal()
  const file = options.reveal.mock.calls[0][0]
  const realLstat = fs.lstat.bind(fs)
  vi.spyOn(fs, 'lstat').mockImplementation((async (
    target: Parameters<typeof fs.lstat>[0],
    opts?: Parameters<typeof fs.lstat>[1]
  ) => {
    if (target === file)
      throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' })
    return realLstat(target, opts)
  }) as typeof fs.lstat)
  await manager.install()
  expect(options.install).not.toHaveBeenCalled()
  expect(manager.snapshot()).toMatchObject({
    status: 'failed',
    downloaded: false,
    integrity: 'unchecked',
    error: { code: 'UPDATE_FAILED' }
  })
})

it('converts stageAppImage integrity errors into UpdateError in installVerifiedUpdate', async () => {
  vi.spyOn(capabilities, 'installCapability').mockReturnValue({
    canInstall: true,
    readiness: 'AUTO_INSTALL_VERIFIED',
    format: 'AppImage'
  })
  const { directory, f, options } = await setup('linux', 'x64', 'standard', 'automatic')
  const appImage = path.join(directory, 'Pi-Harness.AppImage')
  const file = path.join(directory, 'verified.AppImage')
  const header = Buffer.from('7f454c4600000000414902', 'hex')
  await fs.writeFile(appImage, Buffer.concat([header, Buffer.from('old')]), { mode: 0o755 })
  await fs.writeFile(file, f.payload)
  const manifest = verifiedManifest(f.bytes, f.signature, f.trust, f.manifest.version)
  const candidate = {
    bytes: f.bytes,
    signature: f.signature,
    manifest,
    version: manifest.version,
    installer: selectInstaller(manifest, 'linux', 'x64', 'standard')
  }
  const realCopyFile = fs.copyFile.bind(fs)
  vi.spyOn(fs, 'copyFile').mockImplementation(async (src, dest, mode) => {
    await realCopyFile(src, dest, mode)
    const corrupt = Buffer.from(f.payload)
    corrupt[corrupt.length - 1] ^= 1
    await fs.writeFile(dest, corrupt)
  })
  const journal = path.join(directory, 'upgrade.json')
  const attempt = installVerifiedUpdate({
    platform: 'linux',
    arch: 'x64',
    variant: 'standard',
    currentVersion: options.currentVersion,
    candidate,
    file,
    journal,
    appImage,
    relaunch: vi.fn(),
    quit: vi.fn()
  })
  await expect(attempt).rejects.toBeInstanceOf(UpdateError)
  await expect(attempt).rejects.toMatchObject({ reason: 'INTEGRITY_FAILED' })
  expect(JSON.parse(await fs.readFile(journal, 'utf8')).status).toBe('failed')
})

it.each(['reject', 'mismatch'])('invalidates a Windows publisher %s', async (result) => {
  const { manager, options } = await ready()
  class Base {
    async verifySignature() {
      if (result === 'reject') throw new Error('tool failed')
      return 'mismatch'
    }
  }
  const Verified = createVerifiedNsisClass(
    Base as unknown as Parameters<typeof createVerifiedNsisClass>[0]
  )
  options.install.mockImplementation((_candidate, file) => new Verified().start(file))
  await manager.install()
  expect(manager.snapshot()).toMatchObject({
    status: 'failed',
    downloaded: false,
    signature: 'invalid',
    integrity: 'unchecked',
    error: { code: 'INSTALL_SIGNATURE_FAILED' }
  })
})

it.each(['journal', 'reveal'])('keeps a verified download after %s failure', async (step) => {
  const { manager, options, directory } = await ready()
  if (step === 'journal') await fs.mkdir(path.join(directory, 'upgrade.json'))
  else
    options.reveal.mockImplementation(() => {
      throw new Error('reveal failed')
    })
  await expect(manager.reveal()).rejects.toThrow()
  expect(manager.snapshot()).toMatchObject({ downloaded: true, integrity: 'verified' })
})

it('rejects post-download tampering on reveal and never calls install', async () => {
  const { manager, options } = await setup()
  await manager.check()
  await manager.download()
  await manager.reveal()
  const file = options.reveal.mock.calls[0][0]
  await fs.writeFile(file, 'corrupt')
  await expect(manager.reveal()).rejects.toMatchObject({ reason: 'INTEGRITY_FAILED' })
  expect(manager.snapshot()).toMatchObject({
    status: 'failed',
    downloaded: false,
    canInstall: false
  })
  expect(options.install).not.toHaveBeenCalled()
})
it('re-authenticates every retry and rejects a changed release manifest', async () => {
  const { manager, files, f } = await setup()
  await manager.check()
  Object.assign(f.manifest, { releaseNotes: 'changed' })
  const bytes = f.encode()
  files.set('checksums.json', bytes)
  files.set('checksums.json.sig', f.seal(bytes))
  expect(await manager.download()).toMatchObject({
    status: 'failed',
    error: { code: 'MANIFEST_CHANGED' },
    downloaded: false
  })
})
it('cancels during signature re-authentication without treating cancellation as a missing signature', async () => {
  const { manager, fetcher } = await setup()
  await manager.check()
  let waiting = false
  fetcher.mockImplementationOnce(async (_url, init) => {
    waiting = true
    return new Promise<Response>((_resolve, reject) =>
      init!.signal!.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
    )
  })
  const download = manager.download()
  await vi.waitFor(() => expect(waiting).toBe(true))
  expect(await manager.cancel()).toMatchObject({
    status: 'available',
    downloaded: false,
    canInstall: false,
    signature: 'verified',
    error: { code: 'DOWNLOAD_CANCELLED' }
  })
  await download
})
it('does not let automatic policy or user preferences bypass native installer evidence', async () => {
  const { manager, options } = await setup('win32', 'x64', 'standard', 'automatic')
  await manager.preferences({ autoCheck: false, autoDownload: true })
  expect(await manager.check()).toMatchObject({
    downloaded: true,
    canInstall: false,
    status: 'manual_fallback'
  })
  await expect(manager.install()).rejects.toThrow('Automatic installation')
  expect(options.install).not.toHaveBeenCalled()
})
it('requires download consent under the unchanged manual release policy', async () => {
  const { manager, fetcher } = await setup()
  await manager.preferences({ autoCheck: false, autoDownload: true })
  expect(await manager.check()).toMatchObject({
    status: 'available',
    downloaded: false,
    autoDownloadAllowed: false
  })
  expect(fetcher.mock.calls.some(([url]) => url.endsWith('.dmg'))).toBe(false)
})
it('limits automatic installer downloads across restarts without blocking manual download', async () => {
  const { manager, options } = await setup('darwin', 'arm64', 'standard', 'download')
  const run = vi.spyOn(options.downloader, 'run')
  await manager.preferences({ autoCheck: true, autoDownload: true })
  for (let attempt = 0; attempt < 3; attempt++) {
    run.mockRejectedValueOnce(new Error('offline'))
    expect(await manager.check()).toMatchObject({ downloaded: false, status: 'failed' })
  }
  const reopened = new UpdateManager(options)
  expect(await reopened.check()).toMatchObject({
    status: 'available',
    signature: 'verified',
    error: null
  })
  expect(run).toHaveBeenCalledTimes(3)
  expect(await reopened.download()).toMatchObject({ downloaded: true, integrity: 'verified' })
  expect(run).toHaveBeenCalledTimes(4)
  const restored = new UpdateManager(options)
  expect(await restored.check()).toMatchObject({ downloaded: true, integrity: 'verified' })
  expect(run).toHaveBeenCalledTimes(4)
  expect(options.install).not.toHaveBeenCalled()
})
it('recognizes a manual installer after restart before reserving an automatic attempt', async () => {
  const { manager, options, directory } = await setup('darwin', 'arm64', 'standard', 'download')
  await manager.check()
  await manager.download()
  await manager.preferences({ autoCheck: true, autoDownload: true })
  const run = vi.spyOn(options.downloader, 'run')
  const reopened = new UpdateManager(options)
  expect(await reopened.check()).toMatchObject({
    downloaded: true,
    integrity: 'verified',
    downloadProgress: 100
  })
  expect(run).not.toHaveBeenCalled()
  expect(options.install).not.toHaveBeenCalled()
  await reopened.reveal()
  await fs.unlink(options.reveal.mock.calls[0][0])
  const removed = new UpdateManager(options)
  expect(await removed.check()).toMatchObject({ downloaded: false, status: 'available' })
  expect(run).not.toHaveBeenCalled()
  expect(await removed.download()).toMatchObject({ downloaded: true, integrity: 'verified' })
  expect(run).toHaveBeenCalledOnce()
  await expect(fs.access(path.join(directory, 'prefetch-attempts.json'))).rejects.toMatchObject({
    code: 'ENOENT'
  })
})
it('resumes automatic installer downloads on the next local day', async () => {
  const { manager, options } = await setup('darwin', 'arm64', 'standard', 'download')
  const run = vi.spyOn(options.downloader, 'run')
  await manager.preferences({ autoCheck: true, autoDownload: true })
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    vi.setSystemTime(new Date(2026, 11, 31, 23, 59))
    for (let attempt = 0; attempt < 3; attempt++) {
      run.mockRejectedValueOnce(new Error('offline'))
      await manager.check()
    }
    await manager.check()
    expect(run).toHaveBeenCalledTimes(3)
    vi.setSystemTime(new Date(2027, 0, 1))
    expect(await manager.check()).toMatchObject({ downloaded: true, integrity: 'verified' })
    expect(run).toHaveBeenCalledTimes(4)
  } finally {
    vi.useRealTimers()
  }
})
it('persists auto-check opt-out and rejects extra preference fields', async () => {
  const { manager, options, fetcher } = await setup()
  await manager.preferences({ autoCheck: false, autoDownload: false })
  const reopened = new UpdateManager(options)
  reopened.start(0)
  await new Promise((resolve) => setTimeout(resolve, 20))
  reopened.stop()
  expect(reopened.snapshot().preferences.autoCheck).toBe(false)
  expect(fetcher).not.toHaveBeenCalled()
  await expect(
    manager.preferences({
      autoCheck: true,
      autoDownload: true,
      url: 'https://evil.example'
    } as never)
  ).rejects.toThrow()
})
it('rejects all incomplete, foreign or non-native automatic upgrade evidence', () => {
  for (const platform of ['darwin', 'win32', 'linux'])
    for (const arch of ['arm64', 'x64'])
      expect(installCapability(platform, arch, 'standard', '2.2.1', '2.2.2').canInstall).toBe(false)
  expect(
    validatedUpgradeEvidence(
      { native: false },
      { platform: 'win32', arch: 'x64', variant: 'standard', from: '2.2.1', to: '2.2.2' }
    )
  ).toBe(false)
})
it('reports completion only after the target version actually starts and passes health checks', async () => {
  const { options, directory } = await setup()
  await fs.writeFile(
    path.join(directory, 'upgrade.json'),
    JSON.stringify({
      schemaVersion: 1,
      fromVersion: '2.2.0',
      toVersion: '2.2.1',
      variant: 'standard',
      status: 'launched'
    })
  )
  const manager = new UpdateManager(options)
  await manager.preferences({ autoCheck: false, autoDownload: false })
  expect(manager.snapshot().status).toBe('completed')
  expect(options.healthCheck).toHaveBeenCalledOnce()
})

it('reports verification while a manual upgrade startup health check is still running', async () => {
  const { options, directory } = await setup()
  await fs.writeFile(
    path.join(directory, 'upgrade.json'),
    JSON.stringify({
      schemaVersion: 1,
      fromVersion: '2.2.0',
      toVersion: options.currentVersion,
      variant: 'standard',
      status: 'prepared',
      mode: 'manual'
    })
  )
  let finish!: () => void
  const health = new Promise<void>((resolve) => {
    finish = resolve
  })
  options.healthCheck.mockImplementation(() => health)
  const manager = new UpdateManager(options)
  const initializing = manager.preferences({ autoCheck: false, autoDownload: false })
  try {
    await vi.waitFor(() => expect(options.healthCheck).toHaveBeenCalledOnce())
    expect(manager.snapshot()).toMatchObject({ status: 'verifying', canInstall: false })
    expect(JSON.parse(await fs.readFile(path.join(directory, 'upgrade.json'), 'utf8')).status).toBe(
      'prepared'
    )
  } finally {
    finish()
    await initializing
  }
  expect(manager.snapshot().status).toBe('completed')
})

it.each(['healthy', 'unhealthy'])(
  'state requests await the shared %s startup check',
  async (outcome) => {
    const { options, directory, fetcher } = await setup()
    const journal = {
      schemaVersion: 1,
      fromVersion: '2.2.0',
      toVersion: options.currentVersion,
      variant: 'standard',
      status: 'prepared',
      mode: 'manual'
    }
    const journalPath = path.join(directory, 'upgrade.json')
    await fs.writeFile(journalPath, JSON.stringify(journal))
    let finish!: () => void
    const health = new Promise<void>((resolve, reject) => {
      finish = () =>
        outcome === 'healthy' ? resolve() : reject(new Error('Invalid runtime bytes'))
    })
    options.healthCheck.mockImplementation(() => health)
    const manager = new UpdateManager(options)
    let delivered = false
    const first = manager.readState().then((state) => {
      delivered = true
      return state
    })
    const second = manager.readState()
    try {
      await vi.waitFor(() => expect(options.healthCheck).toHaveBeenCalledOnce())
      expect(delivered).toBe(false)
      expect(manager.snapshot()).toMatchObject({ status: 'verifying', canInstall: false })
      expect(JSON.parse(await fs.readFile(journalPath, 'utf8'))).toEqual(journal)
    } finally {
      finish()
      await Promise.all([first, second])
    }
    const state = await first
    expect(state).toEqual(await second)
    expect(state.canInstall).toBe(false)
    expect(options.healthCheck).toHaveBeenCalledOnce()
    expect(fetcher).not.toHaveBeenCalled()
    const saved = JSON.parse(await fs.readFile(journalPath, 'utf8'))
    if (outcome === 'healthy') {
      expect(state.status).toBe('completed')
      expect(saved.status).toBe('completed')
    } else {
      expect(state).toMatchObject({
        status: 'manual_fallback',
        error: { code: 'HEALTH_CHECK_FAILED' }
      })
      expect(saved).toEqual(journal)
    }
  }
)

it('applies a verified download only after the user asks to restart into it', async () => {
  const { manager, options } = await setup()
  await expect(manager.applyInteractive()).rejects.toMatchObject({ reason: 'INSTALL_UNVERIFIED' })
  expect(options.install).not.toHaveBeenCalled()
  await manager.check()
  expect(await manager.download()).toMatchObject({
    status: 'manual_fallback',
    downloaded: true,
    integrity: 'verified',
    canInstall: false
  })
  await expect(manager.applyInteractive()).resolves.toMatchObject({ status: 'restarting' })
  expect(options.install).toHaveBeenCalledTimes(1)
  expect(options.install.mock.calls[0][2]).toEqual({ interactive: true })
  expect(manager.snapshot().canInstall).toBe(false)
})
