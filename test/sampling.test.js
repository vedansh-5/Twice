import assert from 'node:assert/strict'
import test from 'node:test'
import { Detector } from '../lib/detector.js'

// Model acquisition and delivery separately. The sensor takes regular
// readings, but the app receives them together about twice per second.
// These inputs are synthetic. No capture timestamps reach the detector.
function trial(hz, offset, gap, width = 50) {
  const d = new Detector()
  const start = 3200 + offset
  const arrivals = [492, 495, 490, 492, 491, 495, 493, 494]
  const matches = []
  const sampled = []
  let arrival = 0, batch = 0, slot = 0
  let seed = 289 * offset + 2
  function noise() {
    seed = seed * 16807 % 2147483647
    return (seed / 2147483647 - 0.5) * 10
  }
  for (let i = 0; i < 5 * hz; i++) {
    const t = i * (1000 / hz)
    if (t >= arrival) {
      arrival += arrivals[batch++ % arrivals.length]
      slot = 0
    }
    const n = t >= start + gap ? 1 : 0
    const age = t - start - n * gap
    const hit = age >= 0 && age < width
    if (hit && sampled[n] == null) sampled[n] = t
    const result = d.sample(arrival + slot++, 96 * hit + noise(), 128 * hit + noise(), 981 + 120 * hit + noise())
    if (result) matches.push(result)
  }
  return { matches, sampledGap: Math.round(sampled[1] - sampled[0]) }
}

test('variable batch sizes preserve observable pairs across sampling phases', () => {
  for (const hz of [24, 25, 26]) {
    for (const gap of [120, 130, 140, 150, 160, 170, 180, 190, 200]) {
      for (let offset = 0; offset < 492; offset++) {
        const { matches, sampledGap } = trial(hz, offset, gap)
        const eligible = sampledGap >= 120 && sampledGap <= 200
        const context = hz + ' Hz, ' + gap + ' ms, offset ' + offset + ', sampled ' + sampledGap
        assert.equal(matches.length, eligible ? 1 : 0, context)
        if (eligible) assert.ok(Math.abs(matches[0] - sampledGap) <= 5, context)
      }
    }
  }
})

test('variable deliveries reject single holds, rapid rebounds and widely spaced contacts', () => {
  for (const gap of [80, 260, 300, Infinity]) {
    for (let offset = 0; offset < 492; offset++) {
      const { matches } = trial(25, offset, gap, gap === Infinity ? 160 : 50)
      assert.deepEqual(matches, [])
    }
  }
})
