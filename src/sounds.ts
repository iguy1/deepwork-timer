export type CompletionKind = 'focus' | 'break'

type Tone = {
  freq: number
  at: number
  dur: number
  peak: number
  type: OscillatorType
  detune?: number
}

const getAudioContextClass = (): typeof AudioContext | null => {
  const w = window as unknown as {
    AudioContext?: typeof AudioContext
    webkitAudioContext?: typeof AudioContext
  }
  return w.AudioContext ?? w.webkitAudioContext ?? null
}

const addTone = (ctx: AudioContext, dest: AudioNode, start: number, tone: Tone) => {
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = tone.type
  osc.frequency.value = tone.freq
  osc.detune.value = tone.detune ?? 0
  const t0 = start + tone.at
  gain.gain.setValueAtTime(0.0001, t0)
  gain.gain.exponentialRampToValueAtTime(tone.peak, t0 + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + tone.dur)
  osc.connect(gain)
  gain.connect(dest)
  osc.start(t0)
  osc.stop(t0 + tone.dur + 0.05)
}

const focusTones = (): Tone[] => {
  const notes = [523.25, 659.25, 783.99, 1046.5] // C5 E5 G5 C6
  const tones: Tone[] = []
  notes.forEach((freq, i) => {
    const at = i * 0.13
    const last = i === notes.length - 1
    const dur = last ? 2 : 0.9
    tones.push({ freq, at, dur, peak: 0.5, type: 'triangle' })
    tones.push({ freq, at, dur: dur * 0.8, peak: 0.25, type: 'sine' })
    tones.push({ freq: freq * 1.005, at, dur: dur * 0.7, peak: 0.1, type: 'sine', detune: 7 })
  })
  // Bell tail: high partial on the last note.
  tones.push({ freq: 2093, at: 0.39, dur: 1.8, peak: 0.08, type: 'sine' })
  return tones
}

const breakTones = (): Tone[] => [
  { freq: 392, at: 0, dur: 1.2, peak: 0.45, type: 'sine' },
  { freq: 784, at: 0, dur: 0.8, peak: 0.1, type: 'sine' },
  { freq: 523.25, at: 0.28, dur: 1.5, peak: 0.45, type: 'sine' },
  { freq: 1046.5, at: 0.28, dur: 1, peak: 0.1, type: 'sine' },
]

export const playCompletionSound = (enabled: boolean, kind: CompletionKind) => {
  if (!enabled) {
    return
  }

  try {
    const Ctor = getAudioContextClass()
    if (!Ctor) {
      return
    }
    const ctx = new Ctor()
    void ctx.resume?.()
    const isFocus = kind === 'focus'
    const now = ctx.currentTime + 0.02

    const master = ctx.createGain()
    master.gain.value = isFocus ? 0.18 : 0.12
    const limiter = ctx.createDynamicsCompressor()
    master.connect(limiter)
    limiter.connect(ctx.destination)

    // Echo with feedback.
    const delay = ctx.createDelay(1)
    delay.delayTime.value = isFocus ? 0.26 : 0.34
    const feedback = ctx.createGain()
    feedback.gain.value = isFocus ? 0.35 : 0.25
    const wet = ctx.createGain()
    wet.gain.value = 0.4
    delay.connect(feedback)
    feedback.connect(delay)
    delay.connect(wet)
    wet.connect(master)

    const bus = ctx.createGain()
    bus.connect(master)
    bus.connect(delay)

    const tones = isFocus ? focusTones() : breakTones()
    tones.forEach((tone) => addTone(ctx, bus, now, tone))

    const totalMs = (isFocus ? 4.2 : 3.2) * 1000
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined)
    }, totalMs)
  } catch {
    // Audio is optional. Ignore errors.
  }
}

export const unlockAudio = () => {
  try {
    const Ctor = getAudioContextClass()
    if (!Ctor) {
      return
    }
    const ctx = new Ctor()
    const source = ctx.createOscillator()
    const gain = ctx.createGain()
    gain.gain.value = 0.00001
    source.connect(gain)
    gain.connect(ctx.destination)
    source.start()
    source.stop(ctx.currentTime + 0.01)
    void ctx.close().catch(() => undefined)
  } catch {
    // Ignore.
  }
}
