let context: AudioContext | null = null

function audio(): AudioContext | null {
  if (context && context.state !== 'closed') return context
  try {
    context = new AudioContext()
    return context
  } catch {
    return null
  }
}

/** A short, quiet jingle made of detuned bell partials; no audio files needed. */
export async function playSleighBells(volume = 0.06): Promise<void> {
  const ctx = audio()
  if (!ctx) return
  if (ctx.state === 'suspended') await ctx.resume().catch(() => undefined)
  if (ctx.state !== 'running') return
  const now = ctx.currentTime
  const master = ctx.createGain()
  master.gain.value = volume
  master.connect(ctx.destination)
  for (let i = 0; i < 14; i++) {
    const start = now + i * 0.11 + Math.random() * 0.04
    const base = 2100 + Math.random() * 700
    for (const [ratio, level] of [
      [1, 1],
      [2.76, 0.45],
      [5.4, 0.2]
    ] as const) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = base * ratio
      gain.gain.setValueAtTime(0, start)
      gain.gain.linearRampToValueAtTime(level, start + 0.005)
      gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.32)
      osc.connect(gain)
      gain.connect(master)
      osc.start(start)
      osc.stop(start + 0.34)
    }
  }
}
