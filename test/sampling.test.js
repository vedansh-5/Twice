import assert from 'node:assert/strict'
import test from 'node:test'
import { Detector } from '../lib/detector.js'

// Model acquisition and delivery separately. The sensor takes regular
// readings, but the app receives them together about twice per second.
// These inputs are synthetic. No capture timestamps reach the detector.
function trial(hz, offset, gap, width = 50, smooth = false, ready = 3200) {
  const d = new Detector()
  const start = ready + offset
  const arrivals = [492, 495, 490, 492, 491, 495, 493, 494]
  const matches = []
  const sampled = []
  let arrival = 0, batch = 0, slot = 0
  let seed = 289 * offset + 2
  function noise() {
    seed = seed * 16807 % 2147483647
    return (seed / 2147483647 - 0.5) * (smooth ? 24 : 10)
  }
  for (let i = 0; i < 5 * hz; i++) {
    const t = i * (1000 / hz)
    if (t >= arrival) {
      arrival += arrivals[batch++ % arrivals.length]
      slot = 0
    }
    const n = t >= start + gap ? 1 : 0
    const age = t - start - (n ? gap : 0)
    const hit = age >= 0 && age < width
    if (hit && sampled[n] == null) sampled[n] = t
    const level = hit ? (smooth ? 240 * Math.sin(Math.PI * age / width) : 200) : 0
    const result = d.sample(arrival + slot++,
      0.48 * level + noise(), 0.64 * level + noise(), 981 + 0.6 * level + noise())
    if (result) matches.push(result)
  }
  assert.equal(sampled.length, Number.isFinite(gap) ? 2 : 1)
  assert.ok(Number.isFinite(sampled[0]))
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

test('two smooth 80 ms pulses at 150 ms spacing survive uneven delivery with light noise', () => {
  for (let offset = 0; offset < 492; offset++) {
    const { matches } = trial(25, offset, 150, 80, true)
    assert.equal(matches.length, 1, 'offset ' + offset)
    assert.ok(matches[0] >= 120 && matches[0] <= 200)
    assert.deepEqual(trial(25, offset, Infinity, 80, true).matches, [])
  }
})

test('the first 150 ms pair after Ready uses only complete delivery intervals', () => {
  for (let offset = 0; offset < 492; offset++) {
    const { matches, sampledGap } = trial(25, offset, 150, 50, false, 2000)
    assert.deepEqual(matches, [sampledGap], 'offset ' + offset)
  }
})
