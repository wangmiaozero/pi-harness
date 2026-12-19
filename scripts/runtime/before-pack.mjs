import path from 'node:path'
import { assessNodeSecurity } from '../../src/shared/runtime/node-security-policy.mjs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import electronChecksums from 'electron/checksums.json' with { type: 'json' }

export default async function beforePack(context) {
  if (
    !assessNodeSecurity(process.versions.node).executionAllowed ||
    !process.versions.node.startsWith('24.')
  )
    throw new Error('Packaging requires security-patched Node 24 LTS')
  // Use the same SHA-256 manifest as Electron's installer. Without it, @electron/get
  // fetches SHASUMS256.txt from the network even when the ZIP is already cached.
  context.packager.config.electronDownload ??= { checksums: electronChecksums }
  const resources = context.packager.config.extraResources ?? []
  context.packager.config.extraResources = resources.filter((entry) =>
    typeof entry === 'string'
      ? !entry.replaceAll('\\', '/').includes('petpacks')
      : entry.to !== 'petpacks' && !String(entry.from).replaceAll('\\', '/').includes('petpacks')
  )
  context.packager.config.files = (context.packager.config.files ?? []).filter((entry) => {
    if (typeof entry === 'string') return !entry.replaceAll('\\', '/').includes('petpacks')
    return entry.to !== 'resources/petpacks' && !String(entry.from).replaceAll('\\', '/').includes('petpacks')
  })
  const arch = { 1: 'x64', 3: 'arm64' }[context.arch]
  if (!arch) throw new Error('Only official x64 and arm64 runtime distributions can be packaged')
  if (context.electronPlatformName === 'darwin' && arch !== 'arm64')
    throw new Error('macOS packaging requires Apple silicon (arm64)')
  const args = [
    path.join(context.packager.projectDir, 'scripts/runtime/prepare-runtime.mjs'),
    `--platform=${context.electronPlatformName}`,
    `--arch=${arch}`
  ]
  if (process.env.PI_HARNESS_RUNTIME_OFFLINE === '1') args.push('--offline')
  const result = await promisify(execFile)(process.execPath, args, {
    cwd: context.packager.projectDir,
    timeout: 600_000,
    maxBuffer: 4 * 1024 * 1024
  })
  process.stdout.write(result.stdout)
}
