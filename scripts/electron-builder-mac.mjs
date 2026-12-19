import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, Platform, Arch } from 'electron-builder'
import { cleanUnpackedMac } from './clean-unpacked-mac.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export async function buildMacWithCleanup(options, directory) {
  try {
    return await build(options)
  } finally {
    // Wait for all DMG/ZIP work, including failed builds, before removing staging apps.
    await cleanUnpackedMac(directory)
  }
}

export async function buildMac({ projectDir = root, arches = ['arm64'] } = {}) {
  if (arches.length !== 1 || arches[0] !== 'arm64')
    throw new Error('macOS packaging requires Apple silicon (arm64)')
  const directory = path.join(projectDir, 'release')
  return buildMacWithCleanup(
    {
      projectDir,
      targets: Platform.MAC.createTarget(undefined, Arch.arm64),
      config: 'electron-builder.yml',
      publish: 'never'
    },
    directory
  )
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  if (args.length > 1 || (args.length === 1 && args[0] !== '--arm64')) {
    process.stderr.write('Usage: electron-builder-mac.mjs [--arm64]\n')
    process.exitCode = 1
  } else {
    buildMac().catch((error) => {
      console.error(error instanceof Error ? error.message : error)
      process.exitCode = 1
    })
  }
}
