import { test } from "node:test"
import assert from "node:assert/strict"
import {
  clockText, completedEfforts, durationText, elapsedOf, isAlert, momentAt, parseClock,
  pauseClock, resumeClock, signalsBetween, signalToPlay, stacked, startClock, totalMs,
  workedMs, worthSaving, type Config,
} from "../src/engine.ts"
import { sparring } from "../src/store.ts"

const SPARRING = sparring().config

/** Rejoue une séance par pas de `step` ms et note chaque signal joué. */
function replay(config: Config, untilMs: number, step = 100) {
  const played: string[] = []
  let previous = -1
  for (let now = 0; now <= untilMs; now += step) {
    const signal = signalToPlay(config, previous, now)
    if (signal) played.push(`${signal.kind}${signal.round}@${signal.atMs / 1000}`)
    previous = now
  }
  return played
}

test("sparring : 3:00 d'effort, 1:00 de repos, 10 s de préparation par défaut", () => {
  assert.deepEqual(SPARRING, { effort: 180, rest: 60, rounds: 12, prep: 10 })
  assert.equal(totalMs(SPARRING), (10 + 12 * 180 + 11 * 60) * 1000)
  assert.deepEqual(momentAt(SPARRING, 0), { phase: "prep", round: 1, rep: 1, remainingMs: 10_000 })
  assert.deepEqual(momentAt(SPARRING, 10_000), { phase: "effort", round: 1, rep: 1, remainingMs: 180_000 })
  assert.deepEqual(momentAt(SPARRING, 190_000), { phase: "rest", round: 1, rep: 1, remainingMs: 60_000 })
  assert.deepEqual(momentAt(SPARRING, 250_000), { phase: "effort", round: 2, rep: 1, remainingMs: 180_000 })
})

test("préparation à 0 s : le premier round part tout de suite, avec un gong", () => {
  const config = { ...SPARRING, prep: 0 }
  assert.equal(momentAt(config, 0).phase, "effort")
  assert.deepEqual(signalToPlay(config, -1, 0), { kind: "start", atMs: 0, round: 1, rep: 1 })
})

test("préparation réglable", () => {
  const config = { ...SPARRING, prep: 15 }
  assert.equal(momentAt(config, 14_999).phase, "prep")
  assert.equal(momentAt(config, 15_000).phase, "effort")
})

test("le dernier round n'a pas de repos et la séance se termine", () => {
  const config = { effort: 30, rest: 15, rounds: 2, prep: 0 }
  assert.equal(totalMs(config), 75_000)
  assert.equal(momentAt(config, 74_999).phase, "effort")
  assert.deepEqual(momentAt(config, 75_000), { phase: "done", round: 2, rep: 1, remainingMs: 0 })
})

test("signaux d'un fractionné libre : gong, 10 s, triple gong, fin", () => {
  assert.deepEqual(replay({ effort: 30, rest: 15, rounds: 2, prep: 5 }, 85_000), [
    "start1@5", "ten1@25", "end1@35", "start2@50", "ten2@70", "finish2@80",
  ])
})

test("l'alerte des 10 s ne sonne qu'une fois par round", () => {
  const played = replay({ ...SPARRING, rounds: 3 }, 700_000, 37)
  assert.deepEqual(played.filter((s) => s.startsWith("ten")), ["ten1@180", "ten2@420", "ten3@660"])
})

test("pas d'alerte pour un effort de 10 s ou moins", () => {
  const config = { effort: 10, rest: 5, rounds: 2, prep: 0 }
  assert.equal(signalsBetween(config, -1, 60_000).some((s) => s.kind === "ten"), false)
  assert.equal(isAlert(config, momentAt(config, 5_000)), false)
})

test("état d'alerte exactement à 10 s de la fin", () => {
  assert.equal(isAlert(SPARRING, momentAt(SPARRING, 179_999)), false)
  assert.equal(isAlert(SPARRING, momentAt(SPARRING, 180_000)), true)
  assert.equal(isAlert(SPARRING, momentAt(SPARRING, 200_000)), false, "pas pendant le repos")
})

test("sans repos : les rounds s'enchaînent avec un seul gong", () => {
  const config = { effort: 20, rest: 0, rounds: 3, prep: 0 }
  assert.deepEqual(
    replay(config, 70_000).filter((s) => !s.startsWith("ten")),
    ["start1@0", "start2@20", "start3@40", "finish3@60"]
  )
  assert.equal(momentAt(config, 20_000).round, 2)
})

test("sans limite : les rounds continuent", () => {
  const config: Config = { effort: 180, rest: 60, rounds: null, prep: 10 }
  assert.equal(totalMs(config), null)
  const later = 10_000 + 240_000 * 150 + 1000
  assert.deepEqual(momentAt(config, later), { phase: "effort", round: 151, rep: 1, remainingMs: 179_000 })
  assert.equal(signalToPlay(config, later - 2000, 10_000 + 240_000 * 151)?.kind, "start")
})

test("après un long sommeil, les signaux en retard ne sont pas rejoués en rafale", () => {
  assert.equal(signalToPlay(SPARRING, 0, 600_000), null)
  assert.equal(signalToPlay(SPARRING, 0, 250_400)?.round, 2)
})

test("pause et reprise sans dérive, mesurées au temps réel", () => {
  let clock = startClock(1_000_000)
  assert.equal(elapsedOf(clock, 1_005_000), 5000)
  clock = pauseClock(clock, 1_005_000)
  assert.equal(elapsedOf(clock, 1_900_000), 5000)
  assert.equal(pauseClock(clock, 1_950_000), clock, "une seconde pause ne change rien")
  clock = resumeClock(clock, 2_000_000)
  assert.equal(elapsedOf(clock, 2_001_234), 6234)
  for (let i = 0; i < 1000; i++) {
    clock = pauseClock(clock, 2_001_234)
    clock = resumeClock(clock, 2_001_234)
  }
  assert.equal(elapsedOf(clock, 2_001_234), 6234)
})

test("la pause ne fait pas sonner deux fois le même signal", () => {
  const config = { effort: 30, rest: 15, rounds: 2, prep: 0 }
  assert.equal(signalToPlay(config, 19_900, 20_000)?.kind, "ten")
  assert.equal(signalToPlay(config, 20_000, 20_000), null)
  assert.equal(signalToPlay(config, 20_000, 20_100), null)
})

test("rounds effectués, durée réelle et règle d'enregistrement d'un arrêt", () => {
  assert.equal(completedEfforts(SPARRING, 5_000), 0)
  assert.equal(completedEfforts(SPARRING, 189_999), 0)
  assert.equal(completedEfforts(SPARRING, 190_000), 1)
  assert.equal(completedEfforts(SPARRING, 260_000), 1)
  assert.equal(completedEfforts(SPARRING, 430_000), 2)
  assert.equal(completedEfforts(SPARRING, totalMs(SPARRING)! + 9000), 12)
  assert.equal(workedMs(SPARRING, totalMs(SPARRING)! + 9000), 47 * 60_000)
  assert.equal(worthSaving(SPARRING, 69_999), false)
  assert.equal(worthSaving(SPARRING, 70_000), true)
  assert.equal(worthSaving({ effort: 30, rest: 15, rounds: 9, prep: 0 }, 30_000), true)
  assert.equal(worthSaving({ effort: 30, rest: 15, rounds: 9, prep: 10 }, 9000), false)
})

test("chiffres empilés dès une minute, secondes seules ensuite", () => {
  assert.deepEqual(stacked(180_000), ["3", "00"])
  assert.deepEqual(stacked(60_000), ["1", "00"])
  assert.deepEqual(stacked(59_001), ["1", "00"])
  assert.deepEqual(stacked(59_000), ["59"])
  assert.deepEqual(stacked(9_000), ["9"])
})

test("textes de durée et saisie au clavier", () => {
  assert.equal(clockText(180), "3:00")
  assert.equal(clockText(5), "0:05")
  assert.equal(durationText(2820), "47 min")
  assert.equal(durationText(1170), "19 min 30")
  assert.equal(durationText(45), "45 s")
  assert.equal(durationText(4500), "1 h 15 min")
  assert.equal(parseClock("130"), 90)
  assert.equal(parseClock("1:30"), 90)
  assert.equal(parseClock("45"), 45)
  assert.equal(parseClock("abc"), null)
})
