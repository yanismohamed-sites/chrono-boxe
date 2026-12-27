// Séance en plein écran : toute la zone du chrono met en pause, l'arrêt demande un appui maintenu.
import * as React from "react"
import { Pause, Play } from "lucide-react"

import { HoldActionButton } from "@/components/motion/hold-action-button"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { play, unlock } from "./audio.ts"
import {
  clockText, completedEfforts, durationText, elapsedOf, hasSeries, isAlert, momentAt, pauseClock, plannedEfforts,
  resumeClock, signalToPlay, stacked, startClock, workedMs, worthSaving, type Config, type Moment,
} from "./engine.ts"
import { roundsText } from "./history.tsx"
import { Primary } from "./kit.tsx"
import { newId, type Session as Saved } from "./store.ts"
import { useWakeLock } from "./wakelock.ts"

const SOUNDS = { start: "gong", ten: "clappers", end: "triple", finish: "triple" } as const
export const HOLD_MS = 1000

const TONES = {
  prep: "bg-prep text-ink",
  effort: "bg-effort text-ink",
  alert: "bg-alerte text-ink",
  rest: "bg-repos text-ink",
  off: "bg-background text-foreground",
}

const PHASES = { prep: "Préparation", effort: "Effort", rest: "Repos", pause: "Pause globale", done: "" }

function nextText(config: Config, m: Moment) {
  const effort = `Ensuite effort ${clockText(config.effort)}`
  if (m.phase === "prep") return effort
  const series = hasSeries(config)
  const closes = m.rep === (config.reps ?? 1)
  const nextSeries = `Ensuite série ${m.round + 1}`
  if (m.phase === "pause") return nextSeries
  if (m.phase === "rest") return series && closes ? nextSeries : effort
  if (closes && config.rounds !== null && m.round === config.rounds) return series ? "Dernier effort" : "Dernier round"
  if (closes && config.pause) return `Ensuite pause globale ${clockText(config.pause)}`
  if (config.rest > 0) return `Ensuite repos ${clockText(config.rest)}`
  if (!series) return `Ensuite round ${m.round + 1}`
  return closes ? nextSeries : `Ensuite effort ${m.rep + 1}`
}

/* Où on en est : « Round 2 sur 12 », ou la série et l'effort quand il y a des séries. */
function progress(config: Config, m: Moment) {
  const of = (word: string, n: number, total: number | null) => (total === null ? `${word} ${n}` : `${word} ${n} sur ${total}`)
  if (!hasSeries(config)) return [of("Round", m.round, config.rounds)]
  const series = of("Série", m.round, config.rounds)
  if (m.phase === "pause") return [`${series} finie`]
  return [series, of("Effort", m.rep, config.reps ?? 1)]
}

function Digits({ remainingMs }: { remainingMs: number }) {
  const parts = stacked(remainingMs)
  return (
    <span aria-hidden="true" className="flex min-h-0 w-full flex-1 items-center justify-center [container-type:size]">
      {parts.length === 2 ? (
        <span className="chiffres flex flex-col items-center text-[length:min(92cqw,58cqh)] leading-[0.8] couche:flex-row couche:text-[length:min(44cqw,110cqh)]">
          <span data-testid="minutes">{parts[0]}</span>
          <span className="hidden couche:inline">:</span>
          <span data-testid="seconds" className="mt-[0.07em] couche:mt-0">{parts[1]}</span>
        </span>
      ) : (
        <span data-testid="seconds" className="chiffres text-[length:min(92cqw,100cqh)] leading-[0.8] couche:text-[length:min(60cqw,110cqh)]">{parts[0]}</span>
      )}
    </span>
  )
}

/* Sans séries, un effort est un round. */
const efforts = (config: Config, elapsedMs: number): Pick<Saved, "rounds" | "planned" | "unit"> => ({
  rounds: completedEfforts(config, elapsedMs),
  planned: plannedEfforts(config),
  ...(hasSeries(config) && { unit: "efforts" as const }),
})

const spoken = (ms: number) => {
  const s = Math.ceil(ms / 1000)
  return s >= 60 ? `${Math.floor(s / 60)} minutes ${s % 60} secondes` : `${s} secondes`
}

export function Session({ name, config, onFinish, onExit }: { name: string; config: Config; onFinish: (session: Saved) => void; onExit: (session: Saved | null) => void }) {
  const [clock, setClock] = React.useState(() => startClock(Date.now()))
  const [now, setNow] = React.useState(() => clock.startedAt)
  const played = React.useRef(-1)
  const toggledAt = React.useRef(clock.startedAt)
  const saved = React.useRef(false)
  const [date] = React.useState(() => Date.now())

  const elapsed = elapsedOf(clock, now)
  const moment = momentAt(config, elapsed)
  const paused = clock.pausedAt !== null
  const done = moment.phase === "done"
  const alert = isAlert(config, moment)

  React.useEffect(() => {
    if (paused || done) return
    const tick = () => {
      const t = Date.now()
      const next = elapsedOf(clock, t)
      const signal = signalToPlay(config, played.current, next)
      played.current = next
      if (signal) play(SOUNDS[signal.kind])
      setNow(t)
    }
    tick()
    const timer = setInterval(tick, 100)
    document.addEventListener("visibilitychange", tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", tick)
    }
  }, [clock, config, paused, done])

  useWakeLock(!paused && !done)

  const record = (): Saved => ({
    id: newId(),
    name,
    date,
    durationMs: workedMs(config, elapsedOf(clock, Date.now())),
    ...efforts(config, elapsedOf(clock, Date.now())),
  })

  React.useEffect(() => {
    if (!done || saved.current) return
    saved.current = true
    onFinish(record())
  }, [done])

  // La pause globale garde la couleur du repos.
  const tone = done || paused ? "off" : alert ? "alert" : moment.phase === "done" ? "off" : moment.phase === "pause" ? "rest" : moment.phase

  React.useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]')
    const before = meta?.getAttribute("content") ?? ""
    const color = getComputedStyle(document.documentElement)
      .getPropertyValue({ prep: "--prep", effort: "--effort", alert: "--alerte", rest: "--repos", off: "--background" }[tone])
      .trim()
    meta?.setAttribute("content", color)
    return () => meta?.setAttribute("content", before)
  }, [tone])

  const toggle = () => {
    const t = Date.now()
    // Un double toucher involontaire ne doit pas relancer aussitôt.
    if (t - toggledAt.current < 350) return
    toggledAt.current = t
    if (!paused) {
      // Rattraper le temps écoulé depuis le dernier battement avant de figer.
      setNow(t)
      setClock(pauseClock(clock, t))
    } else {
      // iOS peut avoir coupé le son entre-temps : ce toucher le rouvre.
      unlock()
      setNow(t)
      setClock(resumeClock(clock, t))
    }
  }

  const [main, detail] = progress(config, moment)
  const where = detail ? `${main}, ${detail.toLowerCase()}` : main!
  const label = PHASES[moment.phase]

  if (done) {
    const session = { durationMs: workedMs(config, elapsed), ...efforts(config, elapsed) }
    return (
      <main className={cn("zone-sure fixed inset-0 mx-auto flex max-w-md flex-col", TONES.off)}>
        {/* Marges sur un bloc intérieur : zone-sure fixe déjà le padding de l'écran. */}
        <div className="flex min-h-0 flex-1 flex-col px-5">
        <div role="status" className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
          <h1 className="text-4xl font-bold">Séance terminée</h1>
          <p className="text-2xl font-semibold">{name}</p>
          <p className="text-lg text-muted-foreground">{roundsText(session)} en {durationText(session.durationMs / 1000)}</p>
        </div>
        <Primary autoFocus onClick={() => onExit(null)}>Revenir à l’accueil</Primary>
        </div>
      </main>
    )
  }

  return (
    <div data-testid="session" data-tone={tone} className={cn("fixed inset-0", TONES[tone])}>
      <main className="zone-sure mx-auto flex h-full max-w-md flex-col">
        <div className="flex min-h-0 flex-1 flex-col px-4">
        <h1 className="sr-only">Séance {name}</h1>
        <p role="status" className="sr-only">
          {paused ? "En pause" : alert ? "10 dernières secondes" : `${label}, ${where}`}
        </p>
        {/* Le bouton est la phrase visible ; son ::after étend la zone tactile à tout le chrono. */}
        <div className="relative flex min-h-0 w-full flex-1 flex-col items-center text-center">
          <span id="etat" className="sr-only">{`${where}. ${label}. Reste ${spoken(moment.remainingMs)}.`}</span>
          {/* Deux repères l'un sous l'autre, côte à côte quand le téléphone est couché. */}
          <span className="mt-4 flex flex-col items-center gap-1 couche:mt-1 couche:flex-row couche:gap-8">
            <span className={cn("block font-bold couche:text-2xl", detail ? "text-3xl" : "text-4xl")}>{main}</span>
            {detail && <span className="block text-2xl font-semibold">{detail}</span>}
          </span>
          <span className="mt-4 flex min-h-12 items-center justify-center couche:mt-1 couche:min-h-9">
            {paused || alert ? (
              <Badge className={cn("rounded-full border-0 px-5 py-2 text-[22px] font-semibold couche:py-1 couche:text-lg", paused ? "bg-foreground text-background" : "bg-ink text-on-ink")}>
                {paused ? "En pause" : "10 dernières secondes"}
              </Badge>
            ) : (
              <span className={cn("font-bold couche:text-2xl", moment.phase === "pause" ? "text-4xl" : "text-5xl")}>{label}</span>
            )}
          </span>
          <Digits remainingMs={moment.remainingMs} />
          <span className="mt-3 block text-2xl font-semibold couche:mt-1 couche:text-lg">{nextText(config, moment)}</span>
          <button
            autoFocus
            type="button"
            aria-describedby="etat"
            onClick={toggle}
            className="mt-1 flex min-h-12 w-full cursor-pointer items-center justify-center gap-2.5 text-lg font-semibold outline-none after:absolute after:inset-0 after:rounded-3xl focus-visible:after:ring-4 focus-visible:after:ring-current couche:mt-0 couche:min-h-11 couche:text-base"
          >
            {paused ? <Play aria-hidden="true" className="size-6" fill="currentColor" strokeWidth={0} /> : <Pause aria-hidden="true" className="size-6" fill="currentColor" strokeWidth={0} />}
            {paused ? "Toucher pour reprendre" : "Toucher pour mettre en pause"}
          </button>
        </div>
        <HoldActionButton
          holdDuration={HOLD_MS}
          holdingLabel="Maintenir encore"
          completeLabel="Séance arrêtée"
          onHoldComplete={() => onExit(worthSaving(config, elapsedOf(clock, Date.now())) ? record() : null)}
          className={cn("mt-5 h-18 w-full shrink-0 rounded-2xl [--hold-radius:1rem] couche:mt-2 couche:h-14", tone === "off" ? "bg-secondary text-secondary-foreground" : "bg-ink text-on-ink focus-visible:ring-0 focus-visible:ring-offset-0 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ink")}
          fillClassName="bg-destructive text-destructive"
          labelClassName="text-xl font-semibold text-on-ink"
        >
          Maintenir pour arrêter
        </HoldActionButton>
        </div>
      </main>
    </div>
  )
}
