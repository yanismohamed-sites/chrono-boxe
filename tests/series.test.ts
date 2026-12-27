import { test } from "node:test"
import assert from "node:assert/strict"
import {
  completedEfforts, durationText, elapsedOf, hasSeries, isAlert, momentAt, pauseClock, plannedEfforts, resumeClock,
  signalsBetween, signalToPlay, startClock, totalMs, workedMs, worthSaving, type Config,
} from "../src/engine.ts"
import { addPreset, initialData, isSaved, KEY, load, parseData, save, serialize, updatePreset } from "../src/store.ts"
import { restore } from "../src/persist.ts"

/** 2 × (30 s / 30 s), puis 1:00 de pause globale, 2 séries. */
const CONFIG: Config = { effort: 30, rest: 30, rounds: 2, prep: 10, reps: 2, pause: 60 }

const at = (config: Config, second: number) => {
  const m = momentAt(config, second * 1000)
  return `${m.phase} ${m.round}.${m.rep} ${m.remainingMs / 1000}`
}

function replay(config: Config, untilMs: number) {
  const played: string[] = []
  let previous = -1
  for (let now = 0; now <= untilMs; now += 100) {
    const signal = signalToPlay(config, previous, now)
    if (signal) played.push(`${signal.kind}${signal.round}.${signal.rep}@${signal.atMs / 1000}`)
    previous = now
  }
  return played
}

function memory(initial?: string) {
  const map = new Map<string, string>(initial ? [[KEY, initial]] : [])
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  }
}

test("déroulé : la pause globale remplace le dernier repos de la série", () => {
  assert.equal(at(CONFIG, 0), "prep 1.1 10")
  assert.equal(at(CONFIG, 10), "effort 1.1 30")
  assert.equal(at(CONFIG, 40), "rest 1.1 30")
  assert.equal(at(CONFIG, 70), "effort 1.2 30")
  assert.equal(at(CONFIG, 100), "pause 1.2 60", "aucun repos de 30 s avant la pause")
  assert.equal(at(CONFIG, 159), "pause 1.2 1")
  assert.equal(at(CONFIG, 160), "effort 2.1 30")
  assert.equal(at(CONFIG, 220), "effort 2.2 30")
  assert.equal(at(CONFIG, 250), "done 2.2 0")
})

test("durée totale et efforts prévus", () => {
  assert.equal(totalMs(CONFIG), 250_000)
  assert.equal(plannedEfforts(CONFIG), 4)
  const libre = initialData().presets[1]!.config
  assert.deepEqual(libre, { effort: 30, rest: 30, rounds: 3, prep: 10, reps: 4, pause: 60 })
  assert.equal(durationText(totalMs({ ...libre, prep: 0 })! / 1000), "12 min 30")
  assert.equal(totalMs({ ...libre, prep: 0 }), 3 * (4 * 30 + 3 * 30) * 1000 + 2 * 60_000)
})

test("sons : triple gong en fin de série, un gong au départ de la suivante", () => {
  assert.deepEqual(replay(CONFIG, 260_000), [
    "start1.1@10", "ten1.1@30", "end1.1@40", "start1.2@70", "ten1.2@90", "end1.2@100",
    "start2.1@160", "ten2.1@180", "end2.1@190", "start2.2@220", "ten2.2@240", "finish2.2@250",
  ])
})

test("alerte à 0:10 sur chaque effort, jamais pendant la pause globale", () => {
  for (const second of [30, 90, 180, 240]) assert.equal(isAlert(CONFIG, momentAt(CONFIG, second * 1000)), true)
  assert.equal(isAlert(CONFIG, momentAt(CONFIG, 155_000)), false)
})

test("pause globale à 0:00 : le repos normal sépare les séries", () => {
  const config = { ...CONFIG, pause: 0 }
  assert.equal(at(config, 100), "rest 1.2 30")
  assert.equal(at(config, 130), "effort 2.1 30")
  assert.equal(totalMs(config), totalMs({ effort: 30, rest: 30, rounds: 4, prep: 10 }))
  assert.equal(signalsBetween(config, -1, 250_000).filter((s) => s.atMs === 100_000).length, 1)
})

test("pause globale et repos à 0 : efforts enchaînés, un seul signal à la fois", () => {
  const config = { effort: 20, rest: 0, rounds: 2, prep: 0, reps: 2, pause: 0 }
  assert.deepEqual(replay(config, 90_000).filter((s) => !s.startsWith("ten")), [
    "start1.1@0", "start1.2@20", "start2.1@40", "start2.2@60", "finish2.2@80",
  ])
  const withPause = { ...config, pause: 15 }
  assert.deepEqual(replay(withPause, 100_000).filter((s) => !s.startsWith("ten")), [
    "start1.1@0", "start1.2@20", "end1.2@40", "start2.1@55", "start2.2@75", "finish2.2@95",
  ])
})

test("une seule répétition et une pause : la pause remplace le repos", () => {
  const config = { effort: 60, rest: 30, rounds: 2, prep: 0, reps: 1, pause: 90 }
  assert.equal(hasSeries(config), true)
  assert.equal(at(config, 60), "pause 1.1 90")
  assert.equal(totalMs(config), 210_000)
})

test("sans limite : les séries et leurs pauses continuent", () => {
  const config = { ...CONFIG, rounds: null }
  assert.equal(totalMs(config), null)
  assert.equal(plannedEfforts(config), null)
  // Une série et sa pause durent 150 s.
  assert.equal(at(config, 10 + 150 * 80 + 95), "pause 81.2 55")
  assert.equal(completedEfforts(config, (10 + 150 * 80 + 95) * 1000), 162)
})

test("pause et reprise au milieu d'une pause globale : rien ne dérive ni ne resonne", () => {
  let clock = startClock(0)
  clock = pauseClock(clock, 130_000)
  assert.equal(at(CONFIG, elapsedOf(clock, 900_000) / 1000), "pause 1.2 30")
  clock = resumeClock(clock, 900_000)
  assert.equal(elapsedOf(clock, 930_000), 160_000)
  assert.equal(momentAt(CONFIG, elapsedOf(clock, 930_000)).phase, "effort")
  assert.equal(signalToPlay(CONFIG, 130_000, 130_100), null)
  assert.equal(signalToPlay(CONFIG, 159_900, 160_000)?.kind, "start")
})

test("efforts finis, temps gardé et règle d'enregistrement", () => {
  assert.deepEqual([39_999, 40_000, 100_000, 130_000, 189_999, 190_000, 250_000, 999_000].map((ms) => completedEfforts(CONFIG, ms)), [0, 1, 2, 2, 2, 3, 4, 4])
  assert.equal(workedMs(CONFIG, 999_000), 240_000)
  assert.equal(worthSaving(CONFIG, 39_999), false)
  assert.equal(worthSaving(CONFIG, 40_000), true)
})

/** Exactement ce que la version en ligne (73e235d) enregistre. */
const V1 = JSON.stringify({
  version: 1,
  presets: [
    { id: "sparring", name: "Sparring", config: { effort: 120, rest: 45, rounds: 6, prep: 10 } },
    { id: "libre", name: "Fractionné libre", config: { effort: 30, rest: 30, rounds: 10, prep: 10 } },
    { id: "abc", name: "Sac lourd", config: { effort: 90, rest: 30, rounds: null, prep: 0 } },
  ],
  lastId: "abc",
  history: [{ id: "h1", name: "Sac lourd", date: 1_700_000_000_000, durationMs: 600_000, rounds: 5, planned: null }],
})

test("données de la version en ligne : favoris, réglages, choix et historique intacts", () => {
  const data = load(memory(V1))
  assert.deepEqual(data.presets[0]!.config, { effort: 120, rest: 45, rounds: 6, prep: 10 })
  assert.deepEqual(data.presets[2], { id: "abc", name: "Sac lourd", config: { effort: 90, rest: 30, rounds: null, prep: 0 } })
  assert.equal(data.lastId, "abc")
  assert.deepEqual(data.history, JSON.parse(V1).history)
  assert.equal(hasSeries(data.presets[2]!.config), false)
})

test("Fractionné libre jamais réglé : il reçoit les séries ; réglé : rien ne change", () => {
  assert.deepEqual(load(memory(V1)).presets[1]!.config, initialData().presets[1]!.config)
  const tuned = JSON.parse(V1)
  tuned.presets[1].config.rounds = 8
  assert.deepEqual(load(memory(JSON.stringify(tuned))).presets[1]!.config, { effort: 30, rest: 30, rounds: 8, prep: 10 })
})

test("un « 10 séries de 1 » choisi après la mise à jour reste tel quel", () => {
  const storage = memory()
  save(storage, updatePreset(initialData(), "libre", { config: { effort: 30, rest: 30, rounds: 10, prep: 10, reps: 1, pause: 0 } }))
  assert.deepEqual(load(storage).presets[1]!.config, { effort: 30, rest: 30, rounds: 10, prep: 10, reps: 1, pause: 0 })
})

test("favori avec pause globale : enregistré, choisi et relu à l'identique", () => {
  const storage = memory()
  const config = { effort: 20, rest: 10, rounds: null, prep: 5, reps: 8, pause: 90 }
  save(storage, addPreset(load(storage), "Tabata", config, "tab"))
  const read = load(storage)
  assert.deepEqual(read.presets[2], { id: "tab", name: "Tabata", config })
  assert.equal(read.lastId, "tab")
})

test("valeurs hors bornes ramenées dans les limites", () => {
  const data = parseData(JSON.stringify({ presets: [{ id: "x", name: "X", config: { reps: 0, pause: -3 } }] }))
  assert.deepEqual([data.presets[2]!.config.reps, data.presets[2]!.config.pause], [1, 0])
})

test("copie de secours : reprise seulement si les données ont disparu ou sont illisibles", async () => {
  const copy = serialize(addPreset(initialData(), "Sac", CONFIG, "sac"))
  for (const broken of [undefined, "{coupé", "null"]) {
    const storage = memory(broken)
    await restore(storage, async () => copy)
    assert.equal(load(storage).presets[2]!.name, "Sac")
  }
  const current = serialize(initialData())
  const storage = memory(current)
  const mirrored: string[] = []
  await restore(storage, async () => copy, (text) => void mirrored.push(text))
  assert.equal(storage.getItem(KEY), current, "une ancienne copie ne remplace jamais les données présentes")
  assert.deepEqual(mirrored, [current], "la copie est rafraîchie à l'ouverture")
  const empty = memory()
  await restore(empty, async () => "n'importe quoi")
  assert.equal(isSaved(empty.getItem(KEY)), false)
  await restore(undefined, async () => copy)
  await restore(memory(), () => Promise.reject(new Error("bloqué")))
})
