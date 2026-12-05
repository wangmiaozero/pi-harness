import { spawn } from 'node:child_process'
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'

const args = process.argv.slice(2).filter((argument) => argument !== '--')
if (!args.length || args.includes('--help')) {
  process.stdout.write('Usage: pnpm dev:packs <pack directory or parent directory> [...]\n')
  process.exitCode = args.length ? 0 : 1
} else {
  await launch(args)
}

async function launch(directories) {
  const require = createRequire(import.meta.url)
  const viteManifest = require.resolve('electron-vite/package.json')
  const cli = path.join(path.dirname(viteManifest), require(viteManifest).bin['electron-vite'])
  const root = path.resolve(import.meta.dirname, '..')
  const userData = await mkdtemp(path.join(tmpdir(), 'pi-harness-dev-packs-'))
  let buildDir
  try {
    buildDir = await mkdtemp(path.join(root, '.pi-harness-pack-preview-'))
    const { name, productName, version, type } = require(path.join(root, 'package.json'))
    await writeFile(
      path.join(buildDir, 'package.json'),
      JSON.stringify({ name, productName, version, type, main: 'main/index.js' })
    )
    const piDirectory = path.join(userData, 'pi')
    await cp(path.join(root, 'fixtures', 'mock-pi'), piDirectory, { recursive: true })
    const port = await previewPort()
    const child = spawn(process.execPath, [cli, 'dev', '--outDir', buildDir, '--entry', buildDir], {
      cwd: root,
      stdio: 'inherit',
      env: {
        ...process.env,
        PI_HARNESS_USER_DATA: userData,
        PI_HARNESS_PI_CONFIG_DIR: piDirectory,
        PI_CODING_AGENT_DIR: piDirectory,
        PI_HARNESS_SESSION_HOME: path.join(userData, 'sessions'),
        PI_HARNESS_DISABLE_ACCOUNT_DISCOVERY: '1',
        PI_HARNESS_DEV_PACKS_PORT: String(port),
        PI_HARNESS_DEV_PACK_PATHS: JSON.stringify(
          directories.map((directory) => path.resolve(directory))
        )
      }
    })
    const stop = () => child.kill('SIGTERM')
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    try {
      process.exitCode = await new Promise((resolve, reject) => {
        child.once('error', reject)
        child.once('exit', (code) => resolve(code ?? 0))
      })
    } finally {
      process.off('SIGINT', stop)
      process.off('SIGTERM', stop)
    }
  } finally {
    if (buildDir) await rm(buildDir, { recursive: true, force: true })
    await rm(userData, { recursive: true, force: true })
  }
}

async function previewPort() {
  const server = createServer()
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const { port } = server.address()
  await new Promise((resolve) => server.close(resolve))
  return port
}
