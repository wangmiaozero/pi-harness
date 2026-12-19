import { beforeEach, expect, it, vi } from 'vitest'
import { LocalCommands, appNames, loadSky } from './commands'
import { openProgram } from './launcher'

const os = vi.hoisted(() => ({
  external: vi.fn(),
  path: vi.fn(),
  exec: vi.fn((_file: string, _args: string[], _options: unknown, done: (error: null) => void) =>
    done(null)
  )
}))
vi.mock('electron', () => ({
  app: { getPath: (key: string) => '/fixed/' + key },
  shell: { openExternal: os.external, openPath: os.path }
}))
vi.mock('node:child_process', () => ({ default: { execFile: os.exec }, spawn: vi.fn() }))

const signal = new AbortController().signal
beforeEach(() => {
  vi.clearAllMocks()
})

it('matches complete localized commands, never paths, negations or extra actions', () => {
  const commands = new LocalCommands()
  for (const message of ['打开我本地电脑qq', '打开本地电脑的QQ', '请帮我打开 QQ.app', 'open QQ']) {
    expect(commands.match(message)).toEqual({ action: 'open', text: 'qq' })
  }
  expect(commands.match('打開瀏覽器')).toEqual({ action: 'open', text: 'browser' })
  expect(commands.match('Open the Google Chrome app')).toEqual({ action: 'open', text: 'chrome' })
  expect(commands.match('open my downloads folder')).toEqual({ action: 'open', text: 'downloads' })
  expect(commands.match('按下向右键')).toEqual({ action: 'press', text: 'right' })
  expect(commands.match('next tab')).toEqual({ action: 'press', text: 'ctrl+tab' })
  expect(commands.match('打开浏览器，搜索 B站')).toEqual({ action: 'search', text: 'B站' })
  for (const message of [
    '打开浏览器然后付款',
    '不要打开QQ',
    'open /tmp/QQ.app',
    'open chrome; ls',
    'open chrome and send',
    '打开QQ\n打开浏览器',
    '打开浏览器,搜索a\nb',
    'open constructor'
  ])
    expect(commands.match(message)).toBeUndefined()
  expect(new Set(appNames).size).toBe(appNames.length)
})

it('limits a scroll follow-up to a successful step in the same task', () => {
  const commands = new LocalCommands()
  const down = commands.match('向下滚动')!
  expect(commands.match('再滚动一点')).toBeUndefined()
  commands.completed(down)
  expect(commands.match('再滚动一点')).toEqual({ action: 'scroll', dy: 200 })
  commands.completed(down)
  commands.reset()
  expect(commands.match('再滚动一点')).toBeUndefined()
})

it('opens only fixed programs and special folders and never passes a search string as a URL', async () => {
  for (const text of [
    '../QQ',
    'file:///private',
    'constructor',
    'qq; whoami',
    '--args',
    'https://example.org'
  ])
    await expect(openProgram({ action: 'open', text }, signal)).rejects.toThrow()
  await expect(openProgram({ action: 'open', text: 'qq' }, AbortSignal.abort())).rejects.toThrow()
  await expect(openProgram({ action: 'search', text: 'x\nfoo' }, signal)).rejects.toThrow()
  expect(os.exec).not.toHaveBeenCalled()
  expect(os.external).not.toHaveBeenCalled()
  expect(os.path).not.toHaveBeenCalled()
  if (process.platform === 'darwin') {
    for (const [text, app] of [
      ['qq', 'QQ'],
      ['browser', 'Safari']
    ]) {
      await openProgram({ action: 'open', text }, signal)
      expect(os.exec).toHaveBeenLastCalledWith(
        '/usr/bin/open',
        ['-a', app],
        { signal },
        expect.any(Function)
      )
    }
  }
  await openProgram({ action: 'open', text: 'downloads' }, signal)
  expect(os.path).toHaveBeenCalledWith('/fixed/downloads')
  const text = 'B站&foo=1#javascript:alert(1)'
  await openProgram({ action: 'search', text }, signal)
  const url = new URL(os.external.mock.calls[0][0])
  expect(url.origin + url.pathname).toBe('https://www.google.com/search')
  expect(Array.from(url.searchParams)).toEqual([['q', text]])
  expect(url.hash).toBe('')
})

it('only considers fixed Windows QQ installation locations', async () => {
  const { openWindowsApp } = loadSky('./windows-apps')
  const exists = vi.fn((_file: string) => false)
  const run = vi.fn()
  await expect(
    openWindowsApp('qq', { env: { ProgramFiles: 'C:\\Programs' }, exists, run })
  ).rejects.toThrow()
  expect(exists.mock.calls.map(([file]) => file)).toEqual([
    'C:\\Programs\\Tencent\\QQNT\\QQ.exe',
    'C:\\Programs\\Tencent\\QQ\\Bin\\QQ.exe'
  ])
  expect(run).not.toHaveBeenCalled()
})
