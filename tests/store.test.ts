import { test } from "node:test"
import assert from "node:assert/strict"
import {
  HISTORY_MAX, KEY, addPreset, addSession, clearHistory, initialData, load, parseData,
  removePreset, removeSession, save, updatePreset, type Session,
} from "../src/store.ts"

function memory() {
  const map = new Map<string, string>()
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  }
}

const session = (id: string): Session => ({
  id, name: "Sparring", date: 1_700_000_000_000, durationMs: 60_000, rounds: 1, planned: 12,
})

test("premier lancement : Sparring et Fractionné libre, aucun historique", () => {
  const data = load(memory())
  assert.deepEqual(data, initialData())
  assert.deepEqual(data.presets.map((p) => p.name), ["Sparring", "Fractionné libre"])
  assert.equal(data.lastId, "sparring")
})

test("Fractionné libre garde ses réglages et ne se supprime pas", () => {
  const storage = memory()
  const config = { effort: 45, rest: 15, rounds: null, prep: 0 }
  const data = updatePreset(initialData(), "libre", { config })
  assert.equal(removePreset(data, "libre"), data)
  save(storage, { ...data, lastId: "libre" })
  const read = load(storage)
  assert.deepEqual(read.presets[1], { id: "libre", name: "Fractionné libre", config })
  assert.equal(read.presets.length, 2)
  assert.equal(read.lastId, "libre")
})

test("favoris : ajout, renommage, réglage, suppression et relecture", () => {
  const storage = memory()
  let data = addPreset(load(storage), "  Sac   lourd ", { effort: 120, rest: 30, rounds: 8, prep: 10 }, "sac")
  assert.equal(data.lastId, "sac")
  data = updatePreset(data, "sac", { name: "Sac", config: { effort: 90, rest: 30, rounds: null, prep: 0 } })
  assert.equal(save(storage, data), true)
  const read = load(storage)
  assert.deepEqual(read.presets[2], { id: "sac", name: "Sac", config: { effort: 90, rest: 30, rounds: null, prep: 0 } })
  assert.equal(read.lastId, "sac")
  const removed = removePreset(read, "sac")
  assert.equal(removed.presets.length, 2)
  assert.equal(removed.lastId, "libre")
})

test("un nom vide est refusé et Sparring ne se supprime pas", () => {
  const data = initialData()
  assert.equal(addPreset(data, "   ", data.presets[0]!.config), data)
  assert.equal(removePreset(data, "sparring"), data)
  assert.equal(updatePreset(data, "sparring", { name: " " }).presets[0]!.name, "Sparring")
})

test("historique : ordre, plafond, suppression et vidage, relus après enregistrement", () => {
  const storage = memory()
  let data = initialData()
  for (let i = 0; i < HISTORY_MAX + 5; i++) data = addSession(data, session(String(i)))
  save(storage, data)
  data = load(storage)
  assert.equal(data.history.length, HISTORY_MAX)
  assert.equal(data.history[0]!.id, String(HISTORY_MAX + 4))
  assert.equal(removeSession(data, data.history[0]!.id).history.length, HISTORY_MAX - 1)
  assert.deepEqual(clearHistory(data).history, [])
})

test("des données abîmées ne bloquent pas l'application", () => {
  assert.deepEqual(parseData("pas du JSON"), initialData())
  assert.deepEqual(parseData("null"), initialData())
  const data = parseData(JSON.stringify({ presets: [{ id: "x", name: "X", config: { effort: -5, rest: 1e9 } }], history: [null, { id: 3 }] }))
  assert.equal(data.presets[0]!.id, "sparring")
  assert.deepEqual(data.presets[2]!.config, { effort: 5, rest: 5999, rounds: 12, prep: 10 })
  assert.deepEqual(data.history, [])
})

test("stockage refusé : l'application reste utilisable", () => {
  const broken = {
    getItem: () => { throw new Error("refusé") },
    setItem: () => { throw new Error("refusé") },
  }
  assert.deepEqual(load(broken), initialData())
  assert.equal(save(broken, initialData()), false)
  assert.equal(KEY, "chrono-boxe")
})
