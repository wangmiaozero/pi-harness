import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dialog } from 'electron'
import { IPC_INVOKE } from '@shared/ipc/channels'
import { ValidationError } from '../services/errors'
import { registerHarnessPluginsIpc } from './register-harness-plugins'
import type { HarnessPluginHost } from '../harness/plugins/plugin-host'
import type { FileAccessService } from '../files/file-access-service'

vi.mock('electron', () => ({ dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() } }))

const temporary: string[] = []
afterEach(async () => {
  for (const dir of temporary.splice(0)) await fs.rm(dir, { recursive: true, force: true })
})

describe('harness plugins IPC', () => {
  function setup() {
    const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()
    const ipc = {
      handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) =>
        handlers.set(channel, handler)
    }
    const host = {
      list: vi.fn(async () => [{ id: 'team.helpers' }]),
      install: vi.fn(async () => ({ id: 'team.helpers' })),
      setEnabled: vi.fn(async () => {}),
      uninstall: vi.fn(async () => {}),
      evaluate: vi.fn(async () => 'evaluated'),
      exportTrace: vi.fn(async () => ({ spans: [] })),
      applyTeam: vi.fn(async () => 'applied')
    }
    const access = { authorizeRoot: vi.fn(async (root: string) => root) }
    registerHarnessPluginsIpc(
      ipc as never,
      async <T>(fn: () => Promise<T>) => ({ ok: true as const, data: await fn() }),
      host as unknown as HarnessPluginHost,
      access as unknown as FileAccessService
    )
    const run = (channel: string, ...args: unknown[]) => handlers.get(channel)!(null, ...args)
    return { run, host, access }
  }

  it('lists plugins only when no arguments are supplied', async () => {
    const { run, host } = setup()
    await expect(run(IPC_INVOKE.harnessPluginsList)).resolves.toEqual({
      ok: true,
      data: [{ id: 'team.helpers' }]
    })
    expect(host.list).toHaveBeenCalledOnce()
    await expect(run(IPC_INVOKE.harnessPluginsList, { surprise: true })).rejects.toThrow(
      new ValidationError('Invalid Harness plugin request')
    )
    expect(host.list).toHaveBeenCalledOnce()
    await expect(run(IPC_INVOKE.harnessPluginsList, undefined, 'extra')).resolves.toEqual({
      ok: true,
      data: [{ id: 'team.helpers' }]
    })
    expect(host.list).toHaveBeenCalledTimes(2)
  })

  it('installs the directory chosen in Main and returns null on cancel', async () => {
    const { run, host } = setup()
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({
      canceled: false,
      filePaths: ['/plugins/team.helpers']
    })
    await expect(run(IPC_INVOKE.harnessPluginsInstall)).resolves.toEqual({
      ok: true,
      data: { id: 'team.helpers' }
    })
    expect(host.install).toHaveBeenCalledExactlyOnceWith('/plugins/team.helpers')
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: true, filePaths: [] })
    await expect(run(IPC_INVOKE.harnessPluginsInstall)).resolves.toEqual({
      ok: true,
      data: null
    })
    expect(host.install).toHaveBeenCalledOnce()
    await expect(run(IPC_INVOKE.harnessPluginsInstall, { id: 'team.helpers' })).rejects.toThrow(
      'Invalid Harness plugin request'
    )
    expect(dialog.showOpenDialog).toHaveBeenCalledTimes(2)
    expect(host.install).toHaveBeenCalledOnce()
  })

  it('toggles and uninstalls by plugin id and rejects malformed targets', async () => {
    const { run, host } = setup()
    await expect(
      run(IPC_INVOKE.harnessPluginsToggle, { id: 'team.helpers', enabled: true })
    ).resolves.toEqual({ ok: true, data: undefined })
    expect(host.setEnabled).toHaveBeenCalledExactlyOnceWith('team.helpers', true)
    await expect(
      run(IPC_INVOKE.harnessPluginsToggle, { id: 'team.helpers', enabled: 'yes' })
    ).rejects.toThrow(ValidationError)
    await expect(run(IPC_INVOKE.harnessPluginsToggle, { id: 'team.helpers' })).rejects.toThrow(
      'Invalid Harness plugin request'
    )
    expect(host.setEnabled).toHaveBeenCalledOnce()
    await expect(
      run(IPC_INVOKE.harnessPluginsToggle, { id: 'team.helpers', enabled: false }, 'extra')
    ).resolves.toEqual({ ok: true, data: undefined })
    expect(host.setEnabled).toHaveBeenLastCalledWith('team.helpers', false)
    await expect(
      run(IPC_INVOKE.harnessPluginsUninstall, { id: 'team.helpers' })
    ).resolves.toEqual({ ok: true, data: undefined })
    expect(host.uninstall).toHaveBeenCalledExactlyOnceWith('team.helpers')
    await expect(run(IPC_INVOKE.harnessPluginsUninstall, { id: 'TEAM' })).rejects.toThrow(
      'Invalid Harness plugin request'
    )
    expect(host.uninstall).toHaveBeenCalledOnce()
  })

  it('evaluates a contribution with its run identifiers in order', async () => {
    const { run, host } = setup()
    await expect(
      run(IPC_INVOKE.harnessPluginsEvaluate, {
        id: 'team.helpers',
        contributionId: 'report',
        sessionId: 'session-1',
        runId: 'run-1'
      })
    ).resolves.toEqual({ ok: true, data: 'evaluated' })
    expect(host.evaluate).toHaveBeenCalledExactlyOnceWith(
      'team.helpers',
      'report',
      'session-1',
      'run-1'
    )
    await expect(
      run(IPC_INVOKE.harnessPluginsEvaluate, {
        id: 'team.helpers',
        contributionId: 'report',
        sessionId: 'session-1'
      })
    ).rejects.toThrow('Invalid Harness plugin request')
    expect(host.evaluate).toHaveBeenCalledOnce()
  })

  it('exports a trace only after a native destination is chosen', async () => {
    const { run, host } = setup()
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'harness-plugins-export-'))
    temporary.push(dir)
    vi.mocked(dialog.showSaveDialog).mockResolvedValue({
      canceled: false,
      filePath: path.join(dir, 'trace.json')
    })
    await expect(
      run(IPC_INVOKE.harnessPluginsExport, {
        id: 'team.helpers',
        contributionId: 'report',
        sessionId: 'session-1',
        runId: 'run-1'
      })
    ).resolves.toEqual({ ok: true, data: true })
    expect(host.exportTrace).toHaveBeenCalledExactlyOnceWith(
      'team.helpers',
      'report',
      'session-1',
      'run-1'
    )
    vi.mocked(dialog.showSaveDialog).mockResolvedValue({ canceled: true, filePath: '' })
    await expect(
      run(IPC_INVOKE.harnessPluginsExport, {
        id: 'team.helpers',
        contributionId: 'report',
        sessionId: 'session-1',
        runId: 'run-2'
      })
    ).resolves.toEqual({ ok: true, data: false })
    expect(host.exportTrace).toHaveBeenCalledOnce()
    await expect(run(IPC_INVOKE.harnessPluginsExport, { id: 'team.helpers' })).rejects.toThrow(
      'Invalid Harness plugin request'
    )
    expect(dialog.showSaveDialog).toHaveBeenCalledTimes(2)
    expect(host.exportTrace).toHaveBeenCalledOnce()
  })

  it('applies a team template to an authorized root directory', async () => {
    const { run, host, access } = setup()
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({
      canceled: false,
      filePaths: ['/team-root']
    })
    await expect(
      run(IPC_INVOKE.harnessPluginsApplyTeam, { id: 'team.helpers', contributionId: 'report' })
    ).resolves.toEqual({ ok: true, data: 'applied' })
    expect(access.authorizeRoot).toHaveBeenCalledExactlyOnceWith('/team-root')
    expect(host.applyTeam).toHaveBeenCalledExactlyOnceWith('team.helpers', 'report', '/team-root')
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: true, filePaths: [] })
    await expect(
      run(IPC_INVOKE.harnessPluginsApplyTeam, { id: 'team.helpers', contributionId: 'report' })
    ).resolves.toEqual({ ok: true, data: null })
    expect(host.applyTeam).toHaveBeenCalledOnce()
    await expect(
      run(IPC_INVOKE.harnessPluginsApplyTeam, { id: 'team.helpers', extra: true })
    ).rejects.toThrow('Invalid Harness plugin request')
    expect(dialog.showOpenDialog).toHaveBeenCalledTimes(2)
    expect(host.applyTeam).toHaveBeenCalledOnce()
  })
})
