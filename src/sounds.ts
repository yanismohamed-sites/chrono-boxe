// Sons calculés sur l'appareil : aucun fichier audio, aucune requête.

export const RATE = 44100

export type Sound = "gong" | "triple" | "clappers"

function normalise(samples: Float32Array, peak = 0.95) {
  let max = 0
  for (const v of samples) max = Math.max(max, Math.abs(v))
  if (max > 0) for (let i = 0; i < samples.length; i++) samples[i] *= peak / max
  return samples
}

/* Bruit reproductible (xorshift), pour que les claquettes soient toujours les mêmes. */
function noise(seed: number) {
  let s = seed
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0) / 0x7fffffff - 1
  }
}

/** Cloche de ring : partiels inharmoniques, attaque franche. [rapport, niveau, extinction en s] */
const PARTIALS = [
  [1, 0.7, 0.9],
  [2.0, 0.5, 0.7],
  [2.76, 1, 0.55],
  [4.07, 0.55, 0.35],
  [5.4, 0.45, 0.22],
  [8.93, 0.25, 0.1],
] as const

function strike(out: Float32Array, at: number) {
  const start = Math.round(at * RATE)
  const random = noise(7)
  for (let i = start; i < out.length; i++) {
    const t = (i - start) / RATE
    let v = 0
    for (const [ratio, level, decay] of PARTIALS)
      v += level * Math.sin(2 * Math.PI * 540 * ratio * t) * Math.exp(-t / decay)
    if (t < 0.012) v += random() * (1 - t / 0.012)
    out[i] += v * Math.min(1, t / 0.001)
  }
}

/** Claquette en bois : choc très court et deux résonances sèches. */
function clap(out: Float32Array, at: number) {
  const start = Math.round(at * RATE)
  const end = Math.min(out.length, start + Math.round(0.09 * RATE))
  const random = noise(23)
  for (let i = start; i < end; i++) {
    const t = (i - start) / RATE
    const body =
      Math.sin(2 * Math.PI * 1850 * t) * Math.exp(-t / 0.016) +
      0.6 * Math.sin(2 * Math.PI * 2750 * t) * Math.exp(-t / 0.01)
    out[i] += body + random() * Math.exp(-t / 0.004)
  }
}

function fadeOut(samples: Float32Array) {
  const length = Math.round(0.08 * RATE)
  for (let i = 0; i < length; i++) samples[samples.length - 1 - i] *= i / length
  return samples
}

export function render(sound: Sound): Float32Array {
  const make = (seconds: number, times: number[], voice: typeof strike) => {
    const out = new Float32Array(Math.round(seconds * RATE))
    for (const at of times) voice(out, at)
    return normalise(voice === strike ? fadeOut(out) : out)
  }
  if (sound === "gong") return make(2, [0], strike)
  if (sound === "triple") return make(2.8, [0, 0.36, 0.72], strike)
  return make(0.45, [0, 0.16, 0.32], clap)
}
