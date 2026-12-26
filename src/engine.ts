// Moteur du chrono : fonctions pures calculées à partir du temps réel écoulé.
// Aucun compteur décrémenté : un navigateur qui ralentit ne fait pas dériver la séance.

export type Config = {
  /** Secondes d'effort par round. */
  effort: number
  /** Secondes de repos entre deux rounds. */
  rest: number
  /** null : sans limite. */
  rounds: number | null
  /** Secondes de préparation avant le premier round. */
  prep: number
}

export const LIMITS = {
  effort: { min: 5, max: 5999 },
  rest: { min: 0, max: 5999 },
  rounds: { min: 1, max: 99 },
  prep: { min: 0, max: 600 },
} as const

export const ALERT_MS = 10_000
/** Au-delà de ce retard (onglet endormi), un signal n'est plus joué. */
export const LATE_MS = 1500

export type Phase = "prep" | "effort" | "rest" | "done"

export type Moment = { phase: Phase; round: number; remainingMs: number }

export type Signal = {
  kind: "start" | "ten" | "end" | "finish"
  atMs: number
  round: number
}

const prepMs = (c: Config) => c.prep * 1000

export function totalMs(c: Config): number | null {
  if (c.rounds === null) return null
  return prepMs(c) + (c.rounds * c.effort + (c.rounds - 1) * c.rest) * 1000
}

export function momentAt(c: Config, elapsedMs: number): Moment {
  const prep = prepMs(c)
  if (elapsedMs < prep) return { phase: "prep", round: 1, remainingMs: prep - elapsedMs }
  const total = totalMs(c)
  if (total !== null && elapsedMs >= total) return { phase: "done", round: c.rounds!, remainingMs: 0 }
  const effort = c.effort * 1000
  const cycle = effort + c.rest * 1000
  const t = elapsedMs - prep
  const index = Math.floor(t / cycle)
  const inCycle = t - index * cycle
  return inCycle < effort
    ? { phase: "effort", round: index + 1, remainingMs: effort - inCycle }
    : { phase: "rest", round: index + 1, remainingMs: cycle - inCycle }
}

/** Vrai pendant les 10 dernières secondes d'un round d'effort de plus de 10 s. */
export function isAlert(c: Config, m: Moment): boolean {
  return m.phase === "effort" && c.effort * 1000 > ALERT_MS && m.remainingMs <= ALERT_MS
}

/** Signaux dont l'instant tombe dans l'intervalle ]fromMs, toMs]. */
export function signalsBetween(c: Config, fromMs: number, toMs: number): Signal[] {
  const effort = c.effort * 1000
  const cycle = effort + c.rest * 1000
  const prep = prepMs(c)
  const last = c.rounds === null ? Infinity : c.rounds - 1
  const first = Math.max(0, Math.floor((fromMs - prep) / cycle) - 1)
  const until = Math.min(last, Math.floor((toMs - prep) / cycle) + 1)
  const out: Signal[] = []
  const push = (kind: Signal["kind"], atMs: number, round: number) => {
    if (atMs > fromMs && atMs <= toMs) out.push({ kind, atMs, round })
  }
  for (let i = first; i <= until; i++) {
    const start = prep + i * cycle
    const end = start + effort
    push("start", start, i + 1)
    if (effort > ALERT_MS) push("ten", end - ALERT_MS, i + 1)
    if (i === last) push("finish", end, i + 1)
    // Sans repos, le gong du round suivant sonne au même instant : il suffit.
    else if (c.rest > 0) push("end", end, i + 1)
  }
  return out
}

/** Le seul signal à jouer après avoir avancé de fromMs à toMs, ou null. */
export function signalToPlay(c: Config, fromMs: number, toMs: number): Signal | null {
  const due = signalsBetween(c, Math.max(fromMs, toMs - LATE_MS), toMs)
  return due.at(-1) ?? null
}

/** Temps de boxe écoulé, sans la préparation ni les pauses. */
export function workedMs(c: Config, elapsedMs: number): number {
  const total = totalMs(c)
  const capped = total === null ? elapsedMs : Math.min(elapsedMs, total)
  return Math.max(0, capped - prepMs(c))
}

/** Rounds d'effort menés jusqu'au bout. */
export function completedRounds(c: Config, elapsedMs: number): number {
  const effort = c.effort * 1000
  const cycle = effort + c.rest * 1000
  const t = workedMs(c, elapsedMs)
  const count = Math.floor((t + cycle - effort) / cycle)
  return c.rounds === null ? count : Math.min(count, c.rounds)
}

/** Une séance arrêtée n'est gardée qu'après un round fini ou une minute d'effort. */
export function worthSaving(c: Config, elapsedMs: number): boolean {
  if (momentAt(c, elapsedMs).phase === "done") return true
  return completedRounds(c, elapsedMs) >= 1 || workedMs(c, elapsedMs) >= 60_000
}

export type Clock = { startedAt: number; pausedAt: number | null; pausedMs: number }

export const startClock = (now: number): Clock => ({ startedAt: now, pausedAt: null, pausedMs: 0 })

export const elapsedOf = (clock: Clock, now: number): number =>
  Math.max(0, (clock.pausedAt ?? now) - clock.startedAt - clock.pausedMs)

export const pauseClock = (clock: Clock, now: number): Clock =>
  clock.pausedAt === null ? { ...clock, pausedAt: now } : clock

export const resumeClock = (clock: Clock, now: number): Clock =>
  clock.pausedAt === null
    ? clock
    : { ...clock, pausedAt: null, pausedMs: clock.pausedMs + now - clock.pausedAt }

/* Affichage */

const two = (n: number) => String(n).padStart(2, "0")

/** 180 → "3:00", 5 → "0:05". */
export const clockText = (seconds: number) => `${Math.floor(seconds / 60)}:${two(seconds % 60)}`

/** Chiffres géants : ["3", "00"] dès une minute, ["42"] en dessous. */
export function stacked(remainingMs: number): string[] {
  const seconds = Math.ceil(remainingMs / 1000)
  return seconds >= 60 ? [String(Math.floor(seconds / 60)), two(seconds % 60)] : [String(seconds)]
}

/** 2820 → "47 min", 1170 → "19 min 30", 45 → "45 s", 4500 → "1 h 15 min". */
export function durationText(seconds: number): string {
  const s = Math.round(seconds)
  if (s < 60) return `${s} s`
  const h = Math.floor(s / 3600)
  const min = Math.floor((s % 3600) / 60)
  const rest = s % 60
  return [h ? `${h} h` : "", min ? `${min} min` : "", rest ? two(rest) + (min ? "" : " s") : ""]
    .filter(Boolean)
    .join(" ")
}

/** Saisie au clavier : "130" ou "1:30" → 90, "45" → 45. null si illisible. */
export function parseClock(text: string): number | null {
  const clean = text.trim()
  const colon = /^(\d{1,2}):([0-5]?\d)$/.exec(clean)
  if (colon) return Number(colon[1]) * 60 + Number(colon[2])
  if (!/^\d{1,4}$/.test(clean)) return null
  if (clean.length <= 2) return Number(clean)
  return Number(clean.slice(0, -2)) * 60 + Number(clean.slice(-2))
}
