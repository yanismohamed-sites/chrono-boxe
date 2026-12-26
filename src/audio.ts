// Lecture des sons avec Web Audio. Sur iPhone, ce canal se mélange à la musique en cours
// (il ne la coupe pas) mais il se tait quand le mode silencieux est activé.
import { LATE_MS } from "./engine.ts"
import { RATE, render, type Sound } from "./sounds.ts"

let context: AudioContext | null = null
const buffers = new Map<Sound, AudioBuffer>()

function audio(): AudioContext | null {
  if (context && context.state !== "closed") return context
  const Ctor =
    window.AudioContext ?? (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  try {
    context = new Ctor()
    buffers.clear()
    return context
  } catch {
    return null
  }
}

function buffer(ctx: AudioContext, sound: Sound) {
  let found = buffers.get(sound)
  if (!found) {
    const samples = render(sound)
    found = ctx.createBuffer(1, samples.length, RATE)
    found.getChannelData(0).set(samples)
    buffers.set(sound, found)
  }
  return found
}

/** À appeler pendant un toucher : iOS n'autorise le son qu'après un geste. */
export function unlock() {
  const ctx = audio()
  if (!ctx) return
  try {
    if (ctx.state !== "running") void ctx.resume().catch(() => {})
    // Un échantillon muet joué pendant le geste ouvre la sortie sur iOS.
    const source = ctx.createBufferSource()
    source.buffer = ctx.createBuffer(1, 1, RATE)
    source.connect(ctx.destination)
    source.start()
  } catch {
    /* Son indisponible : le chrono continue sans bruit. */
  }
}

export function play(sound: Sound, delay = 0) {
  const ctx = audio()
  if (!ctx) return
  const asked = Date.now()
  const start = () => {
    // Son coupé trop longtemps : le signal n'a plus de sens. Sans ce tri, Web Audio
    // garderait tous les signaux et les ferait sonner ensemble à la reprise.
    if (ctx.state !== "running" || Date.now() - asked > LATE_MS) return
    try {
      const source = ctx.createBufferSource()
      source.buffer = buffer(ctx, sound)
      source.connect(ctx.destination)
      source.start(ctx.currentTime + delay)
    } catch {
      /* Dégradation silencieuse. */
    }
  }
  if (ctx.state === "running") return start()
  try {
    void ctx.resume().then(start, () => {})
  } catch {
    /* Son indisponible : le chrono continue sans bruit. */
  }
}

/** Aperçu : un gong puis le signal des 10 dernières secondes. */
export function testSound() {
  unlock()
  play("gong")
  play("clappers", 1.3)
}
