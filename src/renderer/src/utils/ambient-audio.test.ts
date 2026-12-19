import { afterEach, expect, it, vi } from 'vitest'
import { AmbientMixer, prepareLoop } from './ambient-audio'

function buffer() {
  const data = Float32Array.from({ length: 48000 }, (_, i) => 0.3 * Math.sin(i * 0.08))
  return {
    sampleRate: 16000,
    length: data.length,
    duration: 3,
    numberOfChannels: 1,
    getChannelData: () => data
  } as unknown as AudioBuffer
}

it('crossfades before wrapping and excludes codec padding', () => {
  const clip = buffer()
  const { start, end } = prepareLoop(clip)
  const a = clip.getChannelData(0)
  expect(start).toBeGreaterThan(0.5)
  expect(end).toBeLessThan(clip.duration)
  expect(Math.abs(a[start * clip.sampleRate]! - a[end * clip.sampleRate - 1]!)).toBeLessThan(0.025)
})

function harness() {
  let time = 0
  const starts = vi.fn(),
    stop = vi.fn(),
    close = vi.fn()
  const load = vi.fn(async () => new Response(new Uint8Array([73, 68, 51])))
  vi.stubGlobal('fetch', load)
  vi.stubGlobal(
    'AudioContext',
    class {
      state = 'running'
      get currentTime() {
        return time
      }
      resume = vi.fn()
      close = close
      createGain() {
        return {
          connect: () => this.createDynamicsCompressor(),
          gain: {
            cancelAndHoldAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
            setTargetAtTime: vi.fn()
          }
        }
      }
      createDynamicsCompressor() {
        return { threshold: {}, ratio: {}, knee: {}, attack: {}, connect: vi.fn() }
      }
      createBufferSource() {
        return { connect: (gain: unknown) => gain, start: starts, stop }
      }
      decodeAudioData = buffer
    }
  )
  const label = { 'en-US': 'Waves' }
  const mixer = new AmbientMixer(
    'shore',
    {
      label,
      tracks: ['sea', 'wind'].map((id) => ({
        id,
        name: label,
        file: 'assets/audio/' + id + '.mp3',
        gain: 30,
        license: 'CC0'
      }))
    },
    vi.fn()
  )
  return {
    mixer,
    starts,
    stop,
    close,
    load,
    advance: (seconds: number) => {
      time += seconds
    }
  }
}
afterEach(() => {
  vi.unstubAllGlobals()
})
it('loads only audible voices and changes level without restarting', async () => {
  const { mixer, starts, stop, close, load } = harness()
  await mixer.mix({ sea: 20 }, 1)
  await mixer.mix({ sea: 30 }, 1)
  expect(load).toHaveBeenCalledTimes(1)
  expect(starts).toHaveBeenCalledTimes(1)
  await mixer.mix({ sea: 10, wind: 25 }, 1)
  expect(starts).toHaveBeenCalledTimes(2)
  await mixer.mix({ wind: 25 }, 1)
  expect(stop).toHaveBeenCalledTimes(1)
  mixer.close()
  expect(stop).toHaveBeenCalledTimes(2)
  expect(close).toHaveBeenCalledOnce()
})
it('does not start a voice after disposal during decode', async () => {
  const { mixer, starts, load } = harness()
  let finish!: (r: Response) => void
  load.mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve
      })
  )
  const pending = mixer.mix({ wind: 10 }, 1)
  await Promise.resolve()
  mixer.close()
  finish(new Response(new Uint8Array([73, 68, 51])))
  expect(await pending).toBe(false)
  expect(starts).not.toHaveBeenCalled()
})
it('rejects oversized tracks before decoding', async () => {
  const { mixer, starts, load } = harness()
  load.mockResolvedValueOnce(new Response(null, { headers: { 'content-length': '3000000' } }))
  await expect(mixer.mix({ sea: 80 }, 1)).rejects.toThrow('Invalid file')
  expect(starts).not.toHaveBeenCalled()
  mixer.close()
})

it('resumes at the previous playhead without counting paused time', async () => {
  const { mixer, starts, advance } = harness()
  await mixer.mix({ sea: 30 }, 0.1)
  advance(0.7)
  mixer.pause(0.1)
  advance(20)
  await mixer.mix({ sea: 30 }, 0.1)
  expect(starts.mock.calls[1]![1] - starts.mock.calls[0]![1]).toBeCloseTo(0.7)
  mixer.close()
})
it('rejects a file that only claims to be MP3', async () => {
  const { mixer, starts } = harness()
  const fake = new File(['RIFF0000WAVE'], 'rain.mp3', { type: 'audio/mpeg' })
  await expect(mixer.mix({ _local: 50 }, 1, 71, fake)).rejects.toThrow('Invalid MP3')
  expect(starts).not.toHaveBeenCalled()
  mixer.close()
})
