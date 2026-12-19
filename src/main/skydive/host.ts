import { app, globalShortcut, type BrowserWindow, type IpcMain } from 'electron'
import path from 'node:path'
import { z } from 'zod'
import { IPC_EVENT, IPC_INVOKE } from '@shared/ipc/channels'
import {
  preferences,
  defaults,
  hostCommand,
  barCommand,
  type Status,
  type BarEvent,
  type Preferences
} from '@shared/skydive'
import { isTrustedIpcSender } from '../ipc/trusted-ipc'
import type { LiveVoiceService } from '../agent-settings/voice-service'
import type { VoiceEvent } from '@shared/agent-settings/schema'
import { log } from '../services/logger'
import { JsonStore } from '../services/storage'
import type { Providers } from './brain'
import type { SkyRuntime } from './runtime'

// The store merges patches into the original object. Keep legacy fields (including
// the old top switch) on disk but only expose validated preferences to the bar.
const storedPreferences = preferences.strip()

export class SkyHost {
  private store = new JsonStore<Preferences>(
    path.join(app.getPath('userData'), 'skydive.json'),
    defaults
  )
  private prefs = defaults
  private runtime?: SkyRuntime
  private generation = 0
  private starting = false
  private issue?: string
  private keys = new Set<string>()
  private voice!: LiveVoiceService
  private style?: Extract<BarEvent, { op: 'style' }>
  constructor(
    private main: () => BrowserWindow | null,
    private providers: Providers
  ) {}
  codingTools(id: string): import('@earendil-works/pi-coding-agent').ToolDefinition[] {
    return this.runtime?.codingTools(id) ?? []
  }
  voiceEvent(event: VoiceEvent) {
    return this.runtime?.voiceEvent(event) ?? false
  }
  private status(): Status {
    return {
      phase: this.starting
        ? 'starting'
        : (this.runtime?.phase() ?? (this.issue ? 'error' : 'closed')),
      prefs: this.prefs,
      issue: this.issue,
      active: !!this.runtime || this.starting
    }
  }
  private publish() {
    const main = this.main()
    if (main && !main.isDestroyed()) main.webContents.send(IPC_EVENT.skyStatus, this.status())
  }
  private shortcuts(next: Preferences) {
    for (const key of this.keys) globalShortcut.unregister(key)
    this.keys.clear()
    for (const [key, fn] of [
      [next.emergency, () => this.runtime?.stop()],
      [next.wake, () => void this.toggle()]
    ] as const) {
      try {
        if (globalShortcut.register(key, fn)) this.keys.add(key)
      } catch {
        /* reported below */
      }
    }
    this.issue = this.keys.size === 2 ? undefined : 'shortcut'
  }
  register(voice: LiveVoiceService, ipc: Pick<IpcMain, 'handle'>) {
    this.voice = voice
    void this.store
      .read()
      .then((value) => {
        this.prefs = storedPreferences.parse(value)
        this.shortcuts(this.prefs)
        this.publish()
      })
      .catch(() => {
        this.issue = 'settings'
        this.publish()
      })
    app.once('before-quit', () => {
      this.close()
      for (const key of this.keys) globalShortcut.unregister(key)
    })
    ipc.handle(IPC_INVOKE.skyBar, async (event, ...args) => {
      const rt = this.runtime
      if (!rt || !isTrustedIpcSender(event, rt.bar) || args.length !== 1)
        throw Error('Untrusted SkyDive input')
      const parsed = barCommand.safeParse(args[0])
      if (!parsed.success) throw Error('Invalid SkyDive request')
      const input = parsed.data
      if (input.op === 'close') {
        this.close()
        return
      }
      if (input.op === 'init' && this.style) rt.style(this.style)
      try {
        await rt.command(input)
      } catch {
        rt.error('operation')
      }
    })
    ipc.handle(IPC_INVOKE.skyVoice, async (event, ...args) => {
      const rt = this.runtime
      if (!rt || !isTrustedIpcSender(event, rt.bar) || args.length !== 1)
        throw Error('Untrusted voice input')
      try {
        return { ok: true, data: await rt.audio(args[0]) }
      } catch {
        return { ok: false, error: 'Check Live Voice settings, credentials and microphone access.' }
      }
    })
  }
  async command(args: unknown[]) {
    const [c] = z.tuple([hostCommand]).parse(args)
    if (c.op === 'toggle') await this.toggle()
    if (c.op === 'style') {
      this.style = c
      this.runtime?.style(c)
    }
    if (c.op === 'preferences') {
      const old = this.prefs
      this.shortcuts(c.value)
      if (this.issue) {
        this.shortcuts(old)
        throw Error('Shortcut unavailable')
      }
      try {
        // The settings form may have been open while the bar changed its access level.
        const { wake, emergency, model, input, output } = c.value
        this.prefs = storedPreferences.parse(
          await this.store.update({ wake, emergency, model, input, output })
        )
      } catch (e) {
        this.shortcuts(old)
        throw e
      }
      this.runtime?.configure(this.prefs, this.keys.has(this.prefs.emergency))
      this.publish()
    }
    return this.status()
  }
  private async toggle() {
    if (this.starting) return
    if (this.runtime) {
      this.close()
      return
    }
    const id = ++this.generation
    this.starting = true
    this.publish()
    try {
      const { SkyRuntime } = await import('./runtime')
      if (id !== this.generation) return
      const runtime = (this.runtime = new SkyRuntime(
        this.prefs,
        this.providers,
        this.voice,
        this.keys.has(this.prefs.emergency),
        () => this.publish(),
        () => {
          if (this.runtime === runtime) this.close()
        },
        async (patch) => {
          this.prefs = storedPreferences.parse(await this.store.update(patch))
          this.publish()
        }
      ))
      await runtime.open()
      if (this.keys.size === 2) this.issue = undefined
    } catch {
      if (id === this.generation) {
        this.close()
        log.app.warn('SkyDive window initialization failed')
        this.issue = 'open'
        this.publish()
      }
    } finally {
      if (id === this.generation) {
        this.starting = false
        this.publish()
      }
    }
  }
  close() {
    this.generation++
    this.starting = false
    const rt = this.runtime
    this.runtime = undefined
    rt?.dispose()
    this.publish()
  }
}
