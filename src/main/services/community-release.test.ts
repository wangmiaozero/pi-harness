// @vitest-environment node
import fs from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import {
  validateVersion,
  changelogSection,
  assetNames,
  metadataName,
  validateMetadata,
  validateBuiltMetadata,
  digest
} from '../../../scripts/release/policy.mjs'
import { publishRelease, validateReleaseEvidence } from '../../../scripts/release/publish.mjs'
import { collect } from '../../../scripts/release/collect.mjs'
import { renderReleaseNotes } from '../../../scripts/release/release-notes.mjs'
import { createHash } from 'node:crypto'
import { signingFixture } from '../updater/security/signing-fixture'
const temporary: string[] = []
it('renders English release summaries and feature sections without weakening changelog checks', () => {
  const changelog =
    '## 2.3.19 — 2026-11-04\n\nA user-facing summary.\n\n### Added\n\n#### Native Pi\n\n- Updated Native Pi.\n\n### Fixed\n\n#### Navigation\n\n- Fixed navigation.\n\n## 2.3.18 — 2026-11-03\n\n### Fixed\n- Older release.'
  const notes = renderReleaseNotes(changelog, '2.3.19')
  expect(notes).toMatch(/^# pi-harness v2\.3\.19\n\nA user-facing summary\./)
  expect(notes).toContain('---\n\n## Added\n\n### Native Pi')
  expect(notes).toContain('---\n\n## Fixed\n\n### Navigation')
  expect(notes).not.toContain('Older release')
  expect(notes).toContain('## Downloads')
  expect(notes).not.toContain('-x64.dmg')
  const intel = renderReleaseNotes('', '2.5.3', 'fixture-revision', true)
  expect(intel).toContain('-x64.dmg')
  expect(intel).toContain('November 29, 2027')
  expect(notes).toContain('Windows/Linux ARM64 remain preview targets')
  expect(notes).toContain('Automatic installation has not been validated')
  expect(notes).toContain('checksums.json.sig')
  expect(() => renderReleaseNotes('## Unreleased\n- Future feature.', '2.3.19')).toThrow()
  const preview = renderReleaseNotes('', '2.3.19', 'fixture-revision')
  expect(preview).toMatch(/^# Build Preview 2\.3\.19/)
  expect(preview).toContain('Build previews are unsigned and are not trusted releases')
})
it('uses the builder Linux ARM64 metadata suffix without changing existing feeds', () => {
  expect(metadataName('darwin-x64', 'standard')).toBe('latest-mac.yml')
  expect(metadataName('linux-arm64', 'standard')).toBe('latest-linux-arm64.yml')
  expect(metadataName('darwin-arm64', 'standard')).toBe('latest-mac.yml')
  expect(metadataName('win32-arm64', 'standard')).toBe('latest.yml')
})
afterEach(async () => {
  for (const directory of temporary.splice(0))
    await fs.rm(directory, { recursive: true, force: true })
})
async function directory() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'community-release-'))
  temporary.push(dir)
  return dir
}
it('protects the historical release and rejects noncanonical or mismatched tags', () => {
  for (const tag of ['v2.0.0', 'v02.0.1', 'v2.0.1-beta.1', 'v2.0.1/extra', 'v2.0.2'])
    expect(() => validateVersion('2.0.1', tag)).toThrow()
  expect(() => validateVersion('2.0.1', 'v2.0.1')).not.toThrow()
  expect(() => validateVersion('2.0.0', 'v2.0.0')).toThrow('protected')
  expect(() => changelogSection('## Unreleased\n### Added\n- future', '2.0.1')).toThrow()
  expect(
    changelogSection('## 2.0.1 — 2026-10-16\n### Fixed\n- Real fix\n## 2.0.0 — 2026-10-14', '2.0.1')
  ).not.toContain('2.0.0')
})
it('keeps all supported installer names unique across architectures and variants', () => {
  const names = [
    'darwin-arm64',
    'darwin-x64',
    'win32-x64',
    'win32-arm64',
    'linux-x64',
    'linux-arm64'
  ].flatMap((platform) => assetNames('2.0.1', platform, 'standard'))
  expect(new Set(names).size).toBe(names.length)
  expect(names).toContain('Pi-Harness-Setup-2.0.1.exe')
  expect(names).toContain('Pi-Harness-2.0.1-arm64-mac.zip')
  expect(assetNames('2.5.3', 'darwin-x64', 'standard')).toEqual([
    'Pi-Harness-2.5.3-x64.dmg',
    'Pi-Harness-2.5.3-x64-mac.zip'
  ])
})
it('validates generated payload bytes and rejects wrong variant or unsafe metadata', async () => {
  const dir = await directory()
  const file = 'Pi-Harness-Setup-2.0.1.exe'
  await fs.writeFile(path.join(dir, file), 'payload')
  const metadata = {
    version: '2.0.1',
    files: [{ url: file, size: 7, sha512: await digest(path.join(dir, file), 'sha512', 'base64') }]
  }
  await fs.writeFile(path.join(dir, 'latest.yml'), JSON.stringify(metadata))
  await expect(validateMetadata(dir, 'latest.yml', '2.0.1', [file])).resolves.toBeTruthy()
  await expect(validateMetadata(dir, 'latest.yml', '2.0.1', ['missing.exe'])).rejects.toThrow()
  await fs.writeFile(path.join(dir, file), 'altered')
  await expect(validateMetadata(dir, 'latest.yml', '2.0.1', [file])).rejects.toThrow('integrity')
})
it.each(['darwin-arm64', 'darwin-x64'])(
  'rebuilds missing metadata for complete %s installers and verifies the ZIP',
  async (platform) => {
    const dir = await directory()
    const version = '2.4.18'
    const [dmg, zip] = assetNames(version, platform, 'standard')
    const payload = 'installer zip fixture'
    await fs.writeFile(path.join(dir, dmg), 'installer dmg fixture')
    await fs.writeFile(path.join(dir, zip), payload)

    const sha512 = createHash('sha512').update(payload).digest('base64')
    await expect(validateBuiltMetadata(dir, platform, 'standard', version)).resolves.toMatchObject({
      version,
      files: [{ url: zip, sha512, size: Buffer.byteLength(payload) }],
      path: zip,
      sha512
    })
    await fs.appendFile(path.join(dir, zip), 'corrupted')
    await expect(validateBuiltMetadata(dir, platform, 'standard', version)).rejects.toThrow(
      'Update integrity mismatch'
    )
  }
)

it('requires both macOS installers before rebuilding missing metadata', async () => {
  const dir = await directory()
  const version = '2.4.18'
  const platform = 'darwin-arm64'
  const [dmg, zip] = assetNames(version, platform, 'standard')
  await fs.writeFile(path.join(dir, zip), 'installer zip fixture')
  await expect(validateBuiltMetadata(dir, platform, 'standard', version)).rejects.toMatchObject({
    code: 'ENOENT',
    path: path.join(dir, dmg)
  })
  await expect(fs.stat(path.join(dir, 'latest-mac.yml'))).rejects.toMatchObject({ code: 'ENOENT' })
})

it('requires the builder metadata on non-macOS packages', async () => {
  const dir = await directory()
  const version = '2.4.18'
  const platform = 'win32-x64'
  const [installer] = assetNames(version, platform, 'standard')
  await fs.writeFile(path.join(dir, installer), 'installer fixture')
  await expect(validateBuiltMetadata(dir, platform, 'standard', version)).rejects.toMatchObject({
    code: 'ENOENT',
    path: path.join(dir, 'latest.yml')
  })
})

function fixtureClient() {
  const fixture = signingFixture()
  const assets = new Map<string, Buffer>(
    fixture.manifest.artifacts.map((item) => [item.file, fixture.payload])
  )
  assets.set('checksums.json', fixture.bytes)
  assets.set('checksums.json.sig', fixture.signature)
  assets.set('SHA256SUMS', Buffer.from('fixture sums'))
  const state = {
    id: 1,
    draft: true,
    body: 'marker',
    html_url: 'https://github.com/test/releases/tag/v2.0.1',
    assets: [] as Array<{ name: string; size: number; sha256: string }>
  }
  const client = {
    find: vi.fn(async () => null as unknown),
    create: vi.fn(async (_body: unknown) => state),
    get: vi.fn(async () => state),
    upload: vi.fn(async (_release: unknown, file: any) => {
      state.assets.push(file)
    }),
    hash: vi.fn(async (asset: any) => asset.sha256),
    read: vi.fn(async (asset: any) => assets.get(asset.name)!),
    publish: vi.fn(async () => {})
  }
  const plan = {
    version: '2.0.1',
    tag: 'v2.0.1',
    revision: 'revision',
    marker: 'marker',
    notes: 'notes',
    files: [...assets].map(([name, bytes]) => ({
      name,
      size: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex')
    })),
    manifest: fixture.bytes,
    signature: fixture.signature,
    trust: fixture.trust
  }
  return { state, client, plan }
}
it('publishes only after every remote byte is verified, and leaves failed uploads private', async () => {
  const { client, plan } = fixtureClient()
  await publishRelease(client, plan)
  expect(client.create.mock.calls[0][0]).toMatchObject({ draft: true })
  expect(client.publish).toHaveBeenCalledOnce()
  const failed = fixtureClient()
  failed.client.hash.mockResolvedValue('mismatch')
  await expect(publishRelease(failed.client, failed.plan)).rejects.toThrow('verification')
  expect(failed.client.publish).not.toHaveBeenCalled()
})
it('refuses existing public or unrelated drafts and resumes matching partial drafts without replacing files', async () => {
  for (const override of [{ draft: false }, { body: 'other run' }]) {
    const { client, state, plan } = fixtureClient()
    Object.assign(state, override)
    client.find.mockResolvedValue(state)
    await expect(publishRelease(client, plan)).rejects.toThrow('protected')
    expect(client.upload).not.toHaveBeenCalled()
  }
  const { client, state, plan } = fixtureClient()
  state.assets.push(...plan.files)
  client.find.mockResolvedValue(state)
  await publishRelease(client, plan)
  expect(client.upload).not.toHaveBeenCalled()
  expect(client.publish).toHaveBeenCalledOnce()
})
it('refuses an invalid remote signature even after asset hashes appear to match', async () => {
  const { client, plan } = fixtureClient()
  client.read.mockImplementation(async (asset: any) =>
    asset.name === 'checksums.json' ? plan.manifest : Buffer.from('{}')
  )
  await expect(publishRelease(client, plan)).rejects.toThrow('signature')
  expect(client.publish).not.toHaveBeenCalled()
})
it('rejects missing native platform evidence before producing a release candidate', async () => {
  const input = await directory(),
    output = await directory()
  await expect(collect(input, output, '2.0.1', 'revision')).rejects.toThrow()
  expect(await fs.readdir(output)).toEqual([])
})

it.each([{ previews: [] }, { previews: ['darwin-x64'] }])(
  'checks native evidence and transport integrity with previews $previews',
  async ({ previews }) => {
    const { platforms, variants } = await import('../../../scripts/release/policy.mjs')
    const { verifyCandidate } = await import('../../../scripts/release/verify-candidate.mjs')
    const input = await directory()
    const workspace = await directory()
    const output = path.join(workspace, 'release-artifacts')
    for (const platform of [...platforms, ...previews]) {
      const target = path.join(input, `packages-${platform}`)
      await fs.mkdir(target)
      const report: any = {
        schemaVersion: 1,
        platform,
        version: '2.0.1',
        revision: 'source',
        sourceDigest: 'a'.repeat(64),
        sourceStable: true,
        channel: 'community',
        native: true,
        readiness: 'READY',
        variants: {}
      }
      for (const variant of variants) {
        const artifacts = []
        for (const file of assetNames('2.0.1', platform, variant)) {
          await fs.writeFile(path.join(target, file), `fixture ${platform} ${variant}`)
          artifacts.push({
            file,
            size: (await fs.stat(path.join(target, file))).size,
            sha256: await digest(path.join(target, file))
          })
        }
        report.variants[variant] = {
          build: 'PASS',
          integrity: 'PASS',
          runtime: 'PASS',
          installer: 'PASS',
          e2e: 'PASS',
          sessionRestart: 'PASS',
          tests: 7,
          updateMode: 'manual',
          artifacts
        }
      }
      await fs.writeFile(path.join(target, 'evidence.json'), JSON.stringify(report))
    }
    const reports = await collect(input, output, '2.0.1', 'source')
    const readiness = { readiness: 'READY', channel: 'community', version: '2.0.1', reports }
    const check = (items: unknown) =>
      validateReleaseEvidence({ ...readiness, reports: items }, '2.0.1', 'source', previews)
    expect(() => check([...reports].reverse())).not.toThrow()
    expect(() => check(reports.slice(1))).toThrow('Missing release platforms')
    expect(() => check([reports[1], ...reports.slice(1)])).toThrow('duplicate')
    if (previews.length) {
      expect(() => check(reports.slice(0, -1))).toThrow('Missing release platforms')
      await fs.writeFile(path.join(input, 'packages-darwin-x64/evidence.json'), '{}')
      await expect(collect(input, await directory(), '2.0.1', 'source')).rejects.toThrow(
        'darwin-x64'
      )
    }
    for (const platform of ['darwin-x64', 'linux-arm64', 'win32-arm64'].filter(
      (name) => !previews.includes(name)
    )) {
      const extra = { ...reports[0], platform }
      expect(() => check([...reports, extra])).toThrow('Unexpected')
      expect(() => check([extra, ...reports.slice(1)])).toThrow('Unexpected')
    }
    for (const changes of [
      { readiness: 'NOT_READY' },
      { version: '2.0.0' },
      { revision: 'other' },
      { native: false },
      { channel: 'verified' }
    ])
      expect(() => check([{ ...reports[0], ...changes }, ...reports.slice(1)])).toThrow('tag')

    // Run the actual tag entry point without credentials. An unsigned fixture must stop at signing.
    await fs.writeFile(path.join(workspace, 'package.json'), JSON.stringify({ version: '2.0.1' }))
    await fs.writeFile(path.join(workspace, 'release-readiness.json'), JSON.stringify(readiness))
    await expect(
      promisify(execFile)(process.execPath, [path.resolve('scripts/release/publish.mjs')], {
        cwd: workspace,
        env: {
          GITHUB_EVENT_NAME: 'push',
          GITHUB_REF_TYPE: 'tag',
          GITHUB_SHA: 'source',
          RELEASE_TAG: 'v2.0.1'
        }
      })
    ).rejects.toThrow('Required release signature is missing')
    const manifest = await verifyCandidate(output, '2.0.1', 'source')
    expect(manifest.previewPlatforms ?? []).toEqual(previews)
    expect(await fs.readdir(output)).not.toContain('latest-mac.yml')
    const installer = assetNames('2.0.1', previews[0] ?? 'darwin-arm64', 'standard')[0]
    await fs.writeFile(path.join(output, installer), 'corrupted transport')
    await expect(verifyCandidate(output, '2.0.1', 'source')).rejects.toThrow('integrity')
  }
)

it('rejects publication before uploads if the tag is historical and leaves interrupted uploads in draft', async () => {
  const historical = fixtureClient()
  await expect(
    publishRelease(historical.client, { ...historical.plan, version: '2.0.0', tag: 'v2.0.0' })
  ).rejects.toThrow('protected')
  expect(historical.client.create).not.toHaveBeenCalled()
  const failure = fixtureClient()
  failure.client.upload.mockRejectedValue(new Error('Interrupted upload'))
  await expect(publishRelease(failure.client, failure.plan)).rejects.toThrow('Interrupted')
  expect(failure.client.publish).not.toHaveBeenCalled()
  expect(failure.state.draft).toBe(true)
})
