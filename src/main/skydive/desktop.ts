import {
  app,
  BrowserWindow,
  desktopCapturer,
  screen,
  shell,
  systemPreferences,
  nativeImage
} from 'electron'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import type { Rect } from '@shared/skydive'
import { contains, point, type Args, type Action } from './tools'
import { loadSky as load, type OpenCommand } from './commands'
import { openProgram } from './launcher'
const exec = promisify(execFile)
const root = path.dirname(load.resolve('./package.json'))
type Point = { x: number; y: number }
interface Driver {
  move: (p: Point) => void | Promise<void>
  press: (s: string, signal: AbortSignal) => void | Promise<void>
  type: (t: string | Iterable<string>, signal: AbortSignal) => void | Promise<void>
  scroll: (dy: number) => void | Promise<void>
  click: (p: Point, b: string, n: number) => void | Promise<void>
  dragPoint: (p: Point, phase: string) => void
  typing: () => boolean
  pressing?: () => boolean
}
interface Access {
  focus(): Promise<{ window: string; field?: Rect & { id: string }; frame?: Rect } | null>
  run(op: string, input?: unknown): Promise<unknown>
  close(): void
}
interface Control {
  role: string
  name: string
  x: number
  y: number
  target: object
}
const map: {
  controlMap: (snapshot: unknown, b: Rect) => Control[]
  hints: (a: Control[]) => string
  hit: (a: Control[], x: number, y: number) => Control | null
  findLabel: (a: Control[], q: object) => Control | null
  pointTarget: (t: string) => { label: string; button?: string } | undefined
} = load('./controls/map')
export const bounds = () =>
  new (load('./bar-bounds').BarBounds)() as {
    fit: (s: typeof screen, r: Rect, size: { width: number; height: number }) => Rect
  }
const visibility: {
  everywhere(win: BrowserWindow): void
  onTop(win: BrowserWindow): void
  letGo(win: BrowserWindow): void
} = load('./visibility')
export { visibility }
const {
  movedDuringAction
}: {
  movedDuringAction(mode: string, expected: Point, actual: Point): boolean
} = load('./input-guard')
export class Takeover extends Error {}
const mac = process.platform === 'darwin'
const windows = process.platform === 'win32'
const privacyPanes = {
  accessibility: 'Privacy_Accessibility',
  screen: 'Privacy_ScreenCapture',
  microphone: 'Privacy_Microphone'
} as const

export async function openPrivacy(target: keyof typeof privacyPanes) {
  if (!mac) throw Error('Unsupported platform')
  // Register the current executable with macOS only after an explicit user gesture.
  if (target === 'accessibility' && systemPreferences.isTrustedAccessibilityClient(true)) return
  await shell.openExternal(
    'x-apple.systempreferences:com.apple.preference.security?' + privacyPanes[target]
  )
}

export function permissions() {
  return {
    privacyApp: mac ? (app.isPackaged ? 'Pi-Harness' : 'Electron') : undefined,
    combinedAccess: mac && /^27\.[0-2](?:\.|$)/.test(process.getSystemVersion?.() ?? ''),
    mic:
      process.platform === 'linux'
        ? 'unknown'
        : systemPreferences.getMediaAccessStatus('microphone'),
    screen: mac ? systemPreferences.getMediaAccessStatus('screen') : 'unknown',
    control: mac
      ? systemPreferences.isTrustedAccessibilityClient(false)
      : windows || Boolean(process.env.DISPLAY && !process.env.WAYLAND_DISPLAY)
  }
}
export class Desktop {
  private labels?: {
    readLabel: (frame: string, target: string, signal: AbortSignal) => Promise<Point | null>
    closeLabelWorker: () => void
  }
  private overlay?: BrowserWindow
  private timer?: NodeJS.Timeout
  private access?: Access
  private driver?: Driver
  private items: Control[] = []
  private cursor?: Point
  private target?: string
  private field?: string
  signature = ''
  private previous = ''
  private display?: Rect
  private source = ''
  private crop?: Rect
  private inflight?: Promise<string>
  private inspections = 0
  area?: Rect
  constructor(
    private bar: BrowserWindow,
    private regions?: () => Rect[] | undefined
  ) {}
  private barRects() {
    const b = this.bar.getBounds()
    const rects = this.regions?.()
    return rects ? rects.map((r) => ({ ...r, x: b.x + r.x, y: b.y + r.y })) : [b]
  }
  private overBar(p: Point) {
    return this.barRects().some((r) => contains(r, p))
  }
  async list() {
    const screens = screen.getAllDisplays().map((d) => ({
      id: 'display:' + d.id,
      label: d.label + ' · ' + d.size.width + '×' + d.size.height
    }))
    const windows = await desktopCapturer.getSources({
      types: ['window'],
      thumbnailSize: { width: 0, height: 0 }
    })
    return [
      ...screens,
      ...windows
        .filter((w) => w.name && w.name !== 'SkyDive')
        .slice(0, 128)
        .map((w) => ({ id: w.id, label: w.name.slice(0, 96) }))
    ]
  }
  select(id: string, crop?: Rect) {
    this.dispose()
    this.source = id
    this.crop = crop
  }
  clear() {
    clearTimeout(this.timer)
    this.overlay?.destroy()
    this.overlay = undefined
  }
  dispose() {
    this.clear()
    this.labels?.closeLabelWorker()
    this.labels = undefined
    this.access?.close()
    this.access = undefined
    this.driver = undefined
    this.source = ''
    this.inflight = undefined
    this.reset()
  }
  reset() {
    this.cursor = undefined
    this.target = undefined
    this.field = undefined
    this.items = []
    this.signature = ''
    this.previous = ''
    this.area = undefined
    this.display = undefined
  }
  private async capture(signal: AbortSignal) {
    const id = this.source
    if (['denied', 'restricted'].includes(permissions().screen)) throw Error('permission')
    if (!id) throw Error('share')
    const win = id.startsWith('window:')
    const d = screen.getAllDisplays().find((d) => 'display:' + d.id === id)
    if (!win && !d) throw Error('display')
    const sources = await desktopCapturer.getSources({
      types: [win ? 'window' : 'screen'],
      thumbnailSize: { width: 1440, height: 1080 }
    })
    signal.throwIfAborted()
    const src = sources.find((s) => (win ? s.id === id : s.display_id === String(d!.id)))
    if (!src || src.thumbnail.isEmpty() || this.source !== id) throw Error('capture')
    let img = src.thumbnail
    const size = img.getSize()
    const box = d?.bounds ?? { x: 0, y: 0, ...size }
    const crop = this.crop ?? { x: 0, y: 0, width: box.width, height: box.height }
    if (crop.x + crop.width > box.width || crop.y + crop.height > box.height) throw Error('region')
    const area = { ...crop, x: box.x + crop.x, y: box.y + crop.y }
    const sx = size.width / box.width,
      sy = size.height / box.height
    if (this.crop)
      img = img.crop({
        x: Math.floor(crop.x * sx),
        y: Math.floor(crop.y * sy),
        width: Math.floor(crop.width * sx),
        height: Math.floor(crop.height * sy)
      })
    if (img.isEmpty()) throw Error('region')
    if (d) {
      this.display = box
      this.area = area
      // On ScreenCaptureKit content protection alone does not exclude our windows.
      const { width, height } = img.getSize()
      const pixels = img.toBitmap()
      const protectedAreas = this.bar.isDestroyed() || !this.bar.isVisible() ? [] : this.barRects()
      for (const r of protectedAreas) {
        const x = Math.max(0, Math.floor((r.x - area.x) * sx)),
          end = Math.min(width, Math.ceil((r.x + r.width - area.x) * sx))
        if (end <= x) continue
        for (
          let y = Math.max(0, Math.floor((r.y - area.y) * sy));
          y < Math.min(height, (r.y + r.height - area.y) * sy);
          y++
        )
          pixels.fill(0xff, (y * width + x) * 4, (y * width + end) * 4)
      }
      img = nativeImage.createFromBitmap(pixels, { width, height })
    }
    this.signature = createHash('sha256')
      .update(img.resize({ width: 160 }).toBitmap())
      .digest('hex')
    return img.toJPEG(74).toString('base64')
  }
  async read(signal: AbortSignal) {
    signal.throwIfAborted()
    if (!this.inflight) {
      const request = this.capture(signal).finally(() => {
        if (this.inflight === request) this.inflight = undefined
      })
      this.inflight = request
    }
    const jpeg = await this.inflight
    signal.throwIfAborted()
    return jpeg
  }
  async sample(signal: AbortSignal) {
    // Preview capture must not replace the frame being paired with accessibility data.
    if (this.overlay || this.inspections) return
    const data = await this.read(signal)
    if (this.overlay) return
    if (this.previous === this.signature) return
    this.previous = this.signature
    return data
  }
  private api() {
    return (this.access ??= load('./controls/platform').platformAccess() as Access)
  }
  async inspect(signal: AbortSignal) {
    this.inspections++
    try {
      return await this.inspectFrame(signal)
    } finally {
      this.inspections--
    }
  }
  private async inspectFrame(signal: AbortSignal) {
    this.clear()
    if (!this.bar.isDestroyed() && this.bar.isFocused()) visibility.letGo(this.bar)
    const jpeg = await this.read(signal)
    const signature = this.signature
    if (!this.area || !permissions().control)
      return { jpeg, signature, text: 'Image only. Coordinates 0–1000.' }
    const api = this.api()
    const snapshot = await api.run('snapshot')
    const focus = await api.focus()
    signal.throwIfAborted()
    // Bind each new observation to its own foreground window. Input rechecks it.
    if (this.signature !== signature) throw Error('Screen changed. Observe again.')
    this.cursor = screen.getCursorScreenPoint()
    this.target = focus?.window
    this.field = focus?.field?.id
    this.items = map.controlMap(snapshot, this.nativeArea())
    return { jpeg, signature, text: map.hints(this.items) || 'Use the image. Coordinates 0–1000.' }
  }
  private nativeArea() {
    const a = this.area!
    if (!windows) return a
    const start = screen.dipToScreenPoint({ x: a.x, y: a.y })
    const end = screen.dipToScreenPoint(point(a, 1000, 1000))
    return { ...start, width: end.x - start.x + 1, height: end.y - start.y + 1 }
  }
  async locate(text: string, jpeg: string, signal: AbortSignal) {
    if (!this.area) return
    const q = map.pointTarget(text)
    if (!q) return
    const match = map.findLabel(this.items, q)
    if (match) return match
    // The bundled OCR model is English only. A match may draw a pointer, never authorize input.
    const name = q.button ?? q.label
    if (!/^[ -~]{2,96}$/.test(name)) return
    this.labels ??= load('./pointing') as NonNullable<typeof this.labels>
    const hit = await this.labels.readLabel('data:image/jpeg;base64,' + jpeg, name, signal)
    return hit && { ...hit, name }
  }
  async mark(args: Args, signal: AbortSignal) {
    const b = this.display,
      a = this.area
    if (!b || !a) throw Error('display')
    this.clear()
    const p = point(a, args.x!, args.y!),
      q = point(a, args.x2 ?? args.x!, args.y2 ?? args.y!)
    const x = ((p.x - b.x) * 1000) / b.width,
      y = ((p.y - b.y) * 1000) / b.height
    const mark = { x, y, action: 'pointer' }
    const shapes: object[] = [mark]
    if (args.x2 !== undefined)
      shapes.push({
        action: 'box',
        x: ((Math.min(q.x, p.x) - b.x) * 1000) / b.width,
        y: ((Math.min(q.y, p.y) - b.y) * 1000) / b.height,
        w: (Math.abs(q.x - p.x) * 1000) / b.width,
        h: (Math.abs(q.y - p.y) * 1000) / b.height
      })
    if (args.text) shapes.push({ x, y, action: 'label', text: args.text })
    const win = (this.overlay = new BrowserWindow({
      ...b,
      show: false,
      frame: false,
      transparent: true,
      focusable: false,
      hasShadow: false,
      skipTaskbar: true,
      enableLargerThanScreen: true,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
    }))
    win.setIgnoreMouseEvents(true)
    win.setContentProtection(true)
    win.setAlwaysOnTop(true, 'screen-saver')
    visibility.everywhere(win)
    await win.loadFile(path.join(root, 'overlay.html'), {
      hash: encodeURIComponent(JSON.stringify(shapes))
    })
    if (signal.aborted || this.overlay !== win) {
      if (!win.isDestroyed()) win.destroy()
      return
    }
    win.showInactive()
    this.timer = setTimeout(() => this.clear(), 4000)
  }
  async open(command: OpenCommand, signal: AbortSignal) {
    signal.throwIfAborted()
    if (
      this.crop ||
      (this.source && (!this.source.startsWith('display:') || !permissions().control))
    )
      throw Error('Cannot switch applications in this share')
    this.target = undefined
    await openProgram(command, signal)
  }
  pointer() {
    const area = this.area
    const pos = screen.getCursorScreenPoint()
    if (!area || !contains(area, pos) || this.overBar(pos)) throw Error('pointer')
    return {
      x: Math.round(((pos.x - area.x) * 1000) / area.width),
      y: Math.round(((pos.y - area.y) * 1000) / area.height)
    }
  }
  async perform(action: Action, args: Args, signal: AbortSignal, automatic = false) {
    signal.throwIfAborted()
    if (!this.area || !permissions().control) throw Error('permission')
    if (action === 'launch') return this.open({ action: 'open', text: args.text! }, signal)
    if (action === 'focus_window') {
      if (this.crop) throw Error('Region access cannot switch applications')
      await activate(args.text!, signal)
      this.target = undefined
      return
    }
    if (!this.target) throw Error('focus')
    const driver = (this.driver ??= (
      process.platform === 'linux' ? load('./linux').linux() : load('./native')
    ) as Driver)
    const focus = await this.api().focus()
    signal.throwIfAborted()
    if (focus?.window !== this.target || !focus?.frame || driver.typing() || driver.pressing?.())
      throw Error('focus')
    if (action === 'type' || action === 'keypress') {
      const field = focus.field ?? focus.frame
      const area = this.nativeArea()
      if (
        !contains(area, field) ||
        !contains(area, point(field, 1000, 1000)) ||
        focus.field?.id !== this.field ||
        (action === 'type' && !this.field)
      )
        throw Error('focus')
      if (action === 'type')
        await driver.type(mac ? load('./input-guard').macText(args.text) : args.text!, signal)
      else await driver.press(args.text!, signal)
      return
    }
    const pos = (x: number, y: number) => {
      const p = point(this.area!, x, y)
      const native = windows ? screen.dipToScreenPoint(p) : p
      if (!contains(focus.frame!, native) || this.overBar(p)) throw Error('focus')
      return native
    }
    const p = pos(args.x!, args.y!)
    const item = map.hit(this.items, args.x!, args.y!)
    if (item && !(await this.api().run('matches', item.target))) throw Error('focus')
    signal.throwIfAborted()
    const cursor = screen.getCursorScreenPoint()
    if (automatic && (!this.cursor || movedDuringAction('standard', this.cursor, cursor)))
      throw new Takeover()
    const end = action === 'drag' ? pos(args.x2!, args.y2!) : undefined
    await driver.move(p)
    signal.throwIfAborted()
    if (action === 'click')
      await driver.click(
        p,
        args.button === 'right' ? 'right' : 'left',
        args.button === 'double' ? 2 : 1
      )
    if (action === 'scroll') await driver.scroll(args.dy!)
    if (end) {
      const linux = process.platform === 'linux'
      if (linux) await exec('xdotool', ['mousedown', '1'], { signal })
      else driver.dragPoint(p, 'down')
      let at = p
      try {
        for (let i = 1; i <= 16; i++) {
          await delay(14, undefined, { signal })
          const cursor = screen.getCursorScreenPoint()
          if (movedDuringAction('standard', at, windows ? screen.dipToScreenPoint(cursor) : cursor))
            throw new Takeover()
          at = {
            x: Math.round(p.x + ((end.x - p.x) * i) / 16),
            y: Math.round(p.y + ((end.y - p.y) * i) / 16)
          }
          if (linux) await driver.move(at)
          else driver.dragPoint(at, 'move')
        }
      } finally {
        if (linux) await exec('xdotool', ['mouseup', '1'])
        else driver.dragPoint(at, 'up')
      }
    }
  }
}
async function activate(value: string, signal: AbortSignal) {
  const id = /^window:(\d+):/.exec(value)?.[1]
  if (!id) throw Error('window')
  if (mac) {
    const source = (
      await desktopCapturer.getSources({
        types: ['window'],
        thumbnailSize: { width: 0, height: 0 }
      })
    ).find((w) => w.id === value)
    if (!source?.name) throw Error('window')
    await exec(
      '/usr/bin/osascript',
      [
        '-e',
        `on run argv
 set targetName to item 1 of argv
 tell application "System Events"
 set matches to every application process whose name of windows contains targetName
 if (count matches) is not 1 then error "ambiguous"
 set proc to item 1 of matches
 set frontmost of proc to true
 perform action "AXRaise" of first window of proc whose name is targetName
 end tell
 end run`,
        '--',
        source.name
      ],
      { signal, timeout: 4000 }
    )
  } else if (windows) {
    const lib = load('koffi').load('user32.dll')
    if (!lib.func('int SetForegroundWindow(uintptr_t)')(Number(id))) throw Error('focus')
  } else await exec('xdotool', ['windowactivate', id], { signal, timeout: 3000 })
}
