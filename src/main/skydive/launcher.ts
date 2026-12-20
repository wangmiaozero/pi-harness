import { app, shell } from 'electron'
import childProcess, { spawn } from 'node:child_process'
import { once } from 'node:events'
import { promisify } from 'node:util'
import { appNames, folders, loadSky, programs, type OpenCommand } from './commands'

const windows = loadSky('./windows-apps') as {
  windowsApps: string[]
  openWindowsApp(name: string): Promise<void>
}

export function destination(command: OpenCommand): string {
  if (command.action === 'search') return 'www.google.com'
  const name = command.text
  if (!appNames.includes(name)) throw Error('Unsupported app')
  return process.platform === 'darwin' && Object.hasOwn(programs, name) ? programs[name][0] : name
}

// Adapted from OpenSky openProgram. No user-provided executable, path, or URL.
export async function openProgram(command: OpenCommand, signal: AbortSignal) {
  signal.throwIfAborted()
  const name = command.text
  if (command.action === 'search') {
    if (!/^[^\p{Cc}\p{Cf}]{1,256}$/u.test(name) || !name.trim()) throw Error('Invalid search')
    const url = new URL('https://www.google.com/search')
    url.searchParams.set('q', name)
    return shell.openExternal(url.href)
  }
  if (!appNames.includes(name)) throw Error('Unsupported app')
  const folder = folders.find((entry) => entry === name)
  if (folder) {
    if (await shell.openPath(app.getPath(folder))) throw Error('Folder unavailable')
    return
  }
  if (process.platform === 'linux') return loadSky('./linux').linux().launch(name) as Promise<void>
  if (process.platform === 'win32') {
    const id = name === 'browser' ? 'edge' : name
    if (windows.windowsApps.includes(id)) return windows.openWindowsApp(id)
  }
  if (!Object.hasOwn(programs, name)) throw Error('Unsupported app')
  const [macName, target] = programs[name]
  if (process.platform === 'darwin') {
    await promisify(childProcess.execFile)('/usr/bin/open', ['-a', macName], { signal })
    return
  }
  if (process.platform !== 'win32' || !target) throw Error('Unsupported app')
  if (
    [
      'outlookcal:',
      'mailto:',
      'ms-settings:',
      'spotify:',
      'microsoft.windows.camera:',
      'slack:'
    ].includes(target)
  )
    return shell.openExternal(target)
  if (!['calc.exe', 'notepad.exe', 'explorer.exe'].includes(target)) throw Error('Unsupported app')
  const child = spawn(target, [], { shell: false, detached: true, stdio: 'ignore' })
  await once(child, 'spawn')
  child.unref()
}
