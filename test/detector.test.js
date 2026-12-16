import test from 'node:test'
import assert from 'node:assert/strict'
import { Detector } from '../lib/detector.js'

// The hand is still between the listed one-sample impulses. Units are cm/s².
function replay(impulses, step = 20) {
  const detector = new Detector()
  const pairs = []
  for (let t = 0; t < 2600; t += step) {
    const [x, y, z] = impulses[t] || [0, 0, 981]
    const interval = detector.sample(t, x, y, z)
    if (interval) pairs.push([t, interval])
  }
  return pairs
}

const tap = [150, 0, 981]

// Move the contacts through every millisecond of one sampling period.
// Count what the sensor can see separately from what the detector reports.
function sampledPairs(period, width) {
  let observed = 0
  let detected = 0
  for (let offset = 0; offset < period; offset++) {
    const readings = {}
    let seen = 0
    for (const start of [1000 + offset, 1300 + offset]) {
      const first = Math.ceil(start / period) * period
      if (first < start + width) seen++
      for (let t = first; t < start + width; t += period) readings[t] = tap
    }
    if (seen === 2) observed++
    const pairs = replay(readings, period)
    assert.ok(pairs.length <= 1, 'Duplicate match at offset ' + offset)
    detected += pairs.length
  }
  return { observed, detected }
}

test('reports the interval on the second impulse without waiting for a third', () => {
  assert.deepEqual(replay({ 600: tap, 900: tap }), [[900, 300]])
})

test('uses elapsed time and all three axes at different callback rates', () => {
  const impulses = { 600: [0, -140, 981], 900: [0, 0, 820] }
  for (const step of [10, 20, 50, 100]) {
    assert.deepEqual(replay(impulses, step), [[900, 300]])
  }
})

test('a single captured pulse cannot count as a pair when the other falls between samples', () => {
  // Each 20 ms pulse is half a sample period at 25 Hz. The 300 ms gap shifts
  // the second pulse by exactly half a period, so only one is observed.
  assert.deepEqual(sampledPairs(40, 20), { observed: 0, detected: 0 })
})

test('recognizes both pulses across sampling offsets when each lasts a full period', () => {
  assert.deepEqual(sampledPairs(40, 40), { observed: 40, detected: 40 })
  assert.deepEqual(sampledPairs(20, 20), { observed: 20, detected: 20 })
})

test('ignores a single touch, a rebound and a late second touch', () => {
  assert.deepEqual(replay({ 600: tap, 680: tap, 1300: tap }), [])
})

test('ignores the movement of tapping Start', () => {
  assert.deepEqual(replay({ 60: tap, 360: tap }), [])
})

test('rejects a large impact even between otherwise plausible impulses', () => {
  assert.deepEqual(replay({ 600: tap, 720: [0, 0, 2100], 900: tap }), [])
})

test('requires a quiet stretch between impulses during continuous motion', () => {
  const motion = {}
  for (let t = 600; t <= 1200; t += 40) motion[t] = tap
  assert.deepEqual(replay(motion), [])
})

test('ignores echoes after a pair and rearms for the next gesture', () => {
  assert.deepEqual(replay({
    600: tap, 900: tap, 1000: tap, 1260: tap, 1800: tap, 2100: tap
  }), [[900, 300], [2100, 300]])
})

test('never pairs two bursts across a sensor interruption', () => {
  const detector = new Detector()
  for (let t = 0; t <= 600; t += 20) detector.sample(t, 0, 0, 981)
  detector.sample(620, ...tap)
  detector.sample(640, 0, 0, 981)
  assert.equal(detector.sample(960, ...tap), 0)
})
