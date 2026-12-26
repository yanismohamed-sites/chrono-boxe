import { test } from "node:test"
import assert from "node:assert/strict"
import { RATE, render, type Sound } from "../src/sounds.ts"

/** Nombre de départs nets : l'énergie bondit d'une tranche de 10 ms à la suivante. */
function onsets(samples: Float32Array) {
  const size = RATE / 100
  let previous = 0
  let count = 0
  let lastAt = -100
  for (let i = 0; i * size < samples.length; i++) {
    let energy = 0
    for (const v of samples.subarray(i * size, (i + 1) * size)) energy += v * v
    energy /= size
    if (energy > 0.01 && energy > previous * 2.2 && i - lastAt > 8) {
      count++
      lastAt = i
    }
    previous = energy
  }
  return count
}

test("sons puissants sans saturation, avec le bon nombre de coups", () => {
  const expected: [Sound, number][] = [["gong", 1], ["triple", 3], ["clappers", 3]]
  for (const [sound, strikes] of expected) {
    const samples = render(sound)
    let peak = 0
    for (const v of samples) peak = Math.max(peak, Math.abs(v))
    assert.ok(peak > 0.9 && peak <= 0.951, `${sound} : crête ${peak}`)
    assert.ok(samples.every(Number.isFinite), sound)
    assert.equal(onsets(samples), strikes, sound)
  }
})

test("les sons sont identiques à chaque calcul", () => {
  assert.deepEqual(render("clappers"), render("clappers"))
})
