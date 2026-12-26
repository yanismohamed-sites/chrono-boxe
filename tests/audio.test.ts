import assert from "node:assert/strict"
import test from "node:test"
import { LATE_MS } from "../src/engine.ts"
import { play } from "../src/audio.ts"

/* Faux Web Audio : on choisit quand le son reprend et on compte ce qui part. */
let started = 0
let state = "suspended"
let waiting: Array<() => void> = []
const resume = () => {
  state = "running"
  for (const done of waiting.splice(0)) done()
}
class FakeContext {
  currentTime = 0
  destination = {}
  get state() { return state }
  resume() { return new Promise<void>((done) => waiting.push(done)) }
  createBuffer(_channels: number, length: number) { return { getChannelData: () => new Float32Array(length) } }
  createBufferSource() { return { buffer: null, connect() {}, start: () => void started++ } }
}
Object.assign(globalThis, { window: { AudioContext: FakeContext } })

const settle = () => new Promise((done) => setImmediate(done))

test("son actif : le signal part tout de suite", () => {
  state = "running"
  started = 0
  play("gong")
  assert.equal(started, 1)
})

test("son coupé en séance : rien ne s’empile pour la reprise", async (t) => {
  state = "suspended"
  started = 0
  let now = 1_000_000
  t.mock.method(Date, "now", () => now)
  for (const sound of ["gong", "clappers", "triple", "gong"] as const) {
    play(sound)
    now += 60_000
  }
  resume()
  await settle()
  assert.equal(started, 0)
})

test("son coupé puis repris : seul le signal encore d’actualité sonne", async (t) => {
  state = "suspended"
  started = 0
  let now = 2_000_000
  t.mock.method(Date, "now", () => now)
  play("gong")
  now += 30_000
  play("triple")
  now += LATE_MS - 1
  resume()
  await settle()
  assert.equal(started, 1)
})

test("premier geste : le gong attend la reprise et sonne une fois", async () => {
  state = "suspended"
  started = 0
  play("gong")
  assert.equal(started, 0)
  resume()
  await settle()
  assert.equal(started, 1)
})
