'use client'

/**
 * Sound effects, synthesised.
 *
 * Nothing is loaded from disk or the network: every sound is a few oscillators
 * and a noise burst shaped by an envelope. That keeps the bundle unchanged, has
 * no loading delay on the first tap, and works offline.
 *
 * Browsers refuse to start audio before a user gesture, so the context is
 * created lazily on the first sound and resumed if it was suspended. Every call
 * is wrapped so that a device which refuses audio entirely simply plays nothing
 * rather than breaking the move that triggered it.
 */

export type SoundName =
  | 'tap'
  | 'card'
  | 'bank'
  | 'draw'
  | 'build'
  | 'charge'
  | 'steal'
  | 'refuse'
  | 'pay'
  | 'turn'
  | 'notify'
  | 'error'
  | 'win'

const STORAGE_KEY = 'deal-cards:muted'

let ctx: AudioContext | null = null
let master: GainNode | null = null
let muted = false
let loaded = false

/** Read the saved preference once. Storage can throw in private modes. */
function loadPreference(): void {
  if (loaded || typeof window === 'undefined') return
  loaded = true
  try {
    muted = window.localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    muted = false
  }
}

export function isMuted(): boolean {
  loadPreference()
  return muted
}

export function setMuted(next: boolean): void {
  loadPreference()
  muted = next
  try {
    window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0')
  } catch {
    /* preference simply will not persist */
  }
}

function audio(): { ctx: AudioContext; master: GainNode } | null {
  if (typeof window === 'undefined') return null
  try {
    if (!ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return null
      ctx = new Ctor()
      master = ctx.createGain()
      // Deliberately quiet. This plays on every tap; it must never be the
      // loudest thing on the phone.
      master.gain.value = 0.18
      master.connect(ctx.destination)
    }
    // Safari suspends the context until a gesture; resume is a no-op otherwise.
    if (ctx.state === 'suspended') void ctx.resume()
    return master ? { ctx, master } : null
  } catch {
    return null
  }
}

interface ToneOptions {
  /** Start frequency in Hz. */
  from: number
  /** End frequency; defaults to `from` for a steady note. */
  to?: number
  /** Seconds. */
  duration: number
  /** Delay before the note starts, in seconds. */
  at?: number
  type?: OscillatorType
  gain?: number
}

function tone(o: ToneOptions): void {
  const a = audio()
  if (!a) return
  const start = a.ctx.currentTime + (o.at ?? 0)
  const osc = a.ctx.createOscillator()
  const env = a.ctx.createGain()

  osc.type = o.type ?? 'sine'
  osc.frequency.setValueAtTime(o.from, start)
  if (o.to && o.to !== o.from) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.to), start + o.duration)
  }

  // A short attack stops the click you get from starting at full gain.
  const peak = o.gain ?? 0.6
  env.gain.setValueAtTime(0.0001, start)
  env.gain.exponentialRampToValueAtTime(peak, start + 0.012)
  env.gain.exponentialRampToValueAtTime(0.0001, start + o.duration)

  osc.connect(env)
  env.connect(a.master)
  osc.start(start)
  osc.stop(start + o.duration + 0.02)
}

/** Filtered noise burst — the paper-on-felt part of a card sound. */
function noise(duration: number, cutoff: number, gain = 0.35, at = 0): void {
  const a = audio()
  if (!a) return
  const start = a.ctx.currentTime + at
  const frames = Math.max(1, Math.floor(a.ctx.sampleRate * duration))
  const buffer = a.ctx.createBuffer(1, frames, a.ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < frames; i++) {
    // Fade across the buffer so the burst has a shape rather than a hard stop.
    data[i] = (Math.random() * 2 - 1) * (1 - i / frames)
  }

  const src = a.ctx.createBufferSource()
  src.buffer = buffer

  const filter = a.ctx.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = cutoff

  const env = a.ctx.createGain()
  env.gain.setValueAtTime(gain, start)
  env.gain.exponentialRampToValueAtTime(0.0001, start + duration)

  src.connect(filter)
  filter.connect(env)
  env.connect(a.master)
  src.start(start)
  src.stop(start + duration + 0.02)
}

/**
 * Play one effect. Safe to call from anywhere, including render paths — it
 * never throws and does nothing when muted.
 */
export function play(name: SoundName): void {
  loadPreference()
  if (muted) return

  try {
    switch (name) {
      case 'tap':
        tone({ from: 520, duration: 0.05, type: 'triangle', gain: 0.25 })
        break
      case 'card':
        // A card leaving the hand: brief slide plus a soft landing.
        noise(0.09, 2600, 0.3)
        tone({ from: 380, to: 240, duration: 0.1, type: 'triangle', gain: 0.3 })
        break
      case 'draw':
        noise(0.07, 3200, 0.22)
        tone({ from: 300, to: 560, duration: 0.11, type: 'sine', gain: 0.28 })
        break
      case 'bank':
        // Two bright notes, like coins settling.
        tone({ from: 880, duration: 0.07, type: 'square', gain: 0.16 })
        tone({ from: 1320, duration: 0.1, at: 0.06, type: 'square', gain: 0.13 })
        break
      case 'build':
        tone({ from: 220, duration: 0.08, type: 'square', gain: 0.25 })
        tone({ from: 330, duration: 0.12, at: 0.07, type: 'square', gain: 0.22 })
        break
      case 'charge':
        // Something is being taken from someone: low and falling.
        tone({ from: 300, to: 150, duration: 0.28, type: 'sawtooth', gain: 0.22 })
        break
      case 'steal':
        tone({ from: 700, to: 180, duration: 0.24, type: 'sawtooth', gain: 0.24 })
        break
      case 'refuse':
        // Just Say No: a flat, final two-note shutdown.
        tone({ from: 400, duration: 0.09, type: 'square', gain: 0.26 })
        tone({ from: 280, duration: 0.16, at: 0.09, type: 'square', gain: 0.26 })
        break
      case 'pay':
        tone({ from: 660, duration: 0.07, type: 'triangle', gain: 0.22 })
        tone({ from: 990, duration: 0.12, at: 0.06, type: 'triangle', gain: 0.18 })
        break
      case 'turn':
        tone({ from: 523, duration: 0.12, type: 'sine', gain: 0.3 })
        tone({ from: 784, duration: 0.18, at: 0.11, type: 'sine', gain: 0.26 })
        break
      case 'notify':
        tone({ from: 640, duration: 0.09, type: 'sine', gain: 0.18 })
        break
      case 'error':
        tone({ from: 200, to: 140, duration: 0.18, type: 'sawtooth', gain: 0.22 })
        break
      case 'win':
        // Rising arpeggio.
        tone({ from: 523, duration: 0.14, type: 'triangle', gain: 0.3 })
        tone({ from: 659, duration: 0.14, at: 0.13, type: 'triangle', gain: 0.3 })
        tone({ from: 784, duration: 0.16, at: 0.26, type: 'triangle', gain: 0.3 })
        tone({ from: 1047, duration: 0.34, at: 0.4, type: 'triangle', gain: 0.32 })
        break
    }
  } catch {
    /* audio is a nicety; never let it break a move */
  }
}

/** Map a submitted move onto the sound that fits it. */
export function soundForMove(type: string): SoundName {
  switch (type) {
    case 'draw':
    case 'passGo':
      return 'draw'
    case 'bank':
      return 'bank'
    case 'playProperty':
    case 'moveWild':
      return 'card'
    case 'playBuilding':
      return 'build'
    case 'rent':
    case 'debtCollector':
    case 'birthday':
      return 'charge'
    case 'slyDeal':
    case 'forcedDeal':
    case 'dealBreaker':
      return 'steal'
    case 'justSayNo':
      return 'refuse'
    case 'pay':
      return 'pay'
    case 'discard':
      return 'card'
    case 'endTurn':
      return 'tap'
    default:
      return 'tap'
  }
}
