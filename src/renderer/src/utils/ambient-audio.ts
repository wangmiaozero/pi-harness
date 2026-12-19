import { marketFileUrl } from '@shared/market/urls'
import type { AmbientAudio } from '@shared/market/theme-scene'

// Blend the last second into the first, excluding codec padding on both sides.
export function prepareLoop(buffer: AudioBuffer) {
  const rate = buffer.sampleRate
  const pad = Math.floor(rate * 0.08)
  const end = buffer.length - pad
  const span = Math.min(rate, Math.floor((end - pad) / 3))
  if (span < rate * 0.1) throw new Error('Short audio')
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const samples = buffer.getChannelData(c)
    for (let i = 0; i < span; i++) {
      const theta = (Math.PI * 0.5 * i) / span
      samples[end - span + i] =
        samples[end - span + i]! * Math.cos(theta) + samples[pad + i]! * Math.sin(theta)
    }
  }
  return { start: (pad + span) / rate, end: end / rate }
}
type Voice = { node: AudioBufferSourceNode; gain: GainNode; started: number; id: string }
export class AmbientMixer {
  private ctx = new AudioContext({ sampleRate: 32000 })
  private master = this.ctx.createGain()
  private voices = new Map<string, Voice>()
  private pending = new Map<string, Promise<AudioBuffer>>()
  private positions = new Map<string, number>()
  private fading = new Map<string, Voice>()
  private revision = 0
  private cancel = new AbortController()
  constructor(
    private pack: string,
    private audio: AmbientAudio,
    state: (running: boolean) => void
  ) {
    const limiter = this.ctx.createDynamicsCompressor()
    limiter.threshold.value = -10
    limiter.ratio.value = 18
    limiter.knee.value = 2
    limiter.attack.value = 0.003
    this.master.gain.value = 0
    this.master.connect(limiter).connect(this.ctx.destination)
    this.ctx.onstatechange = () => state(this.ctx.state === 'running')
  }
  volume(value: number) {
    this.master.gain.setTargetAtTime(value / 100, this.ctx.currentTime, 0.025)
  }
  private source?: File
  private load(file: string) {
    const existing = this.pending.get(file)
    if (existing) return existing
    const local = file === '_local' ? this.source : undefined
    const input = local
      ? Promise.resolve(new Response(local))
      : fetch(marketFileUrl('theme', this.pack, file), { signal: this.cancel.signal })
    const job: Promise<AudioBuffer> = input
      .then(async (r) => {
        if (!r.ok || Number(r.headers.get('content-length')) > 2097152)
          throw new Error('Invalid file')
        const data = await r.arrayBuffer()
        if (data.byteLength > 2097152) throw new Error('Large audio')
        const head = new Uint8Array(data, 0, 3)
        if (
          !(head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) &&
          !(head[0] === 255 && (head[1]! & 224) === 224)
        )
          throw new Error('Invalid MP3')
        const buffer = await this.ctx.decodeAudioData(data)
        if (buffer.duration > 90 || buffer.numberOfChannels > 2) throw new Error('Invalid audio')
        return buffer
      })
      .finally(() => {
        if (this.pending.get(file) === job) this.pending.delete(file)
      })
    this.pending.set(file, job)
    return job
  }
  private stop(voice: Voice, fade: number) {
    const now = this.ctx.currentTime
    const old = this.fading.get(voice.id)
    if (old) old.node.stop(now)
    this.fading.set(voice.id, voice)
    const p = voice.gain.gain
    p.cancelAndHoldAtTime(now)
    p.linearRampToValueAtTime(0, now + fade)
    voice.node.stop(now + fade)
  }
  async mix(levels: Record<string, number>, fade: number, interval = 71, local?: File) {
    const revision = ++this.revision
    try {
      await this.ctx.resume()
      if (this.ctx.state !== 'running') throw new Error('Unavailable')
      if (revision !== this.revision) return false
      if (local !== this.source) {
        const previous = this.voices.get('_local')
        if (previous) {
          this.stop(previous, fade)
          this.voices.delete('_local')
        }
        this.positions.delete('_local')
        this.pending.delete('_local')
        this.source = local
      }
      const wanted = this.audio.tracks.filter((t) => (levels[t.id] ?? 0) > 0)
      if (local && levels._local)
        wanted.push({
          id: '_local',
          file: '_local',
          gain: 0,
          license: 'local',
          name: { 'en-US': local.name }
        })
      const buffers = await Promise.all(
        wanted.map((t) => (this.voices.has(t.id) ? null : this.load(t.file)))
      )
      if (revision !== this.revision) return false
      const now = this.ctx.currentTime
      for (const [id, voice] of this.voices)
        if (!levels[id]) {
          this.stop(voice, fade)
          this.voices.delete(id)
        }
      const headroom = Math.max(
        1,
        Math.sqrt(wanted.reduce((n, t) => n + (levels[t.id]! / 100) ** 2, 0))
      )
      wanted.forEach((t, i) => {
        let voice = this.voices.get(t.id)
        if (!voice) {
          const node = this.ctx.createBufferSource()
          const gain = this.ctx.createGain()
          const buffer = buffers[i]!
          const loop = prepareLoop(buffer)
          node.buffer = buffer
          node.loop = true
          node.loopStart = loop.start
          node.loopEnd = loop.end
          gain.gain.value = 0
          node.connect(gain).connect(this.master)
          node.onended = () => {
            if (this.fading.get(t.id)?.node === node) this.fading.delete(t.id)
            node.disconnect()
            gain.disconnect()
          }
          const offset = (this.positions.get(t.id) ?? 0) % (loop.end - loop.start)
          this.positions.delete(t.id)
          node.start(0, loop.start + offset)
          voice = { node, gain, started: now - offset, id: t.id }
          this.voices.set(t.id, voice)
        }
        // Interval tracks contain a single strike followed by a silent tail.
        if (t.interval && voice.node.buffer)
          voice.node.loopEnd = Math.min(
            voice.node.buffer.duration - 0.08,
            voice.node.loopStart + interval
          )
        const p = voice.gain.gain
        p.cancelAndHoldAtTime(now)
        p.linearRampToValueAtTime(levels[t.id]! / 100 / headroom, now + (buffers[i] ? fade : 0.06))
      })
      return true
    } catch (error) {
      if (revision === this.revision) throw error
      return false
    }
  }
  pause(fade: number) {
    this.revision++
    for (const voice of this.voices.values()) {
      this.positions.set(voice.id, this.ctx.currentTime - voice.started)
      this.stop(voice, fade)
    }
    this.voices.clear()
  }
  close(fade = 0) {
    this.ctx.onstatechange = null
    this.cancel.abort()
    this.pause(fade)
    this.source = undefined
    this.positions.clear()
    const close = () => {
      this.fading.clear()
      void this.ctx.close()
    }
    if (fade && this.ctx.state === 'running') window.setTimeout(close, fade * 1000 + 30)
    else close()
  }
}
