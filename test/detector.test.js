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
    for (const start of [1000 + offset, 1150 + offset]) {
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
  assert.deepEqual(replay({ 600: tap, 750: tap }, 10), [[750, 150]])
})

test('uses elapsed time and all three axes at different callback rates', () => {
  const impulses = { 600: [0, -140, 981], 760: [0, 0, 820] }
  for (const step of [10, 20, 40]) {
    assert.deepEqual(replay(impulses, step), [[760, 160]])
  }
})

test('a 25 Hz stream sees both 20 ms pulses at only 10 of 40 offsets', () => {
  assert.deepEqual(sampledPairs(40, 20), { observed: 10, detected: 10 })
})

test('recognizes both pulses across sampling offsets when each lasts a full period', () => {
  assert.deepEqual(sampledPairs(40, 40), { observed: 40, detected: 40 })
  assert.deepEqual(sampledPairs(20, 20), { observed: 20, detected: 20 })
})

test('ignores a single touch, a rebound and a late second touch', () => {
  assert.deepEqual(replay({ 600: tap, 680: tap, 1300: tap }), [])
})

test('ignores the movement of tapping Start', () => {
  assert.deepEqual(replay({ 60: tap, 220: tap }), [])
})

test('rejects a large impact even between otherwise plausible impulses', () => {
  assert.deepEqual(replay({ 600: tap, 680: [0, 0, 2100], 760: tap }), [])
})

test('requires a quiet stretch between impulses during continuous motion', () => {
  const motion = {}
  for (let t = 600; t <= 1200; t += 40) motion[t] = tap
  assert.deepEqual(replay(motion), [])
})

test('ignores echoes after a pair and rearms for the next gesture', () => {
  assert.deepEqual(replay({
    600: tap, 760: tap, 940: tap, 1100: tap, 1800: tap, 1960: tap
  }), [[760, 160], [1960, 160]])
})

test('never pairs two bursts across a sensor interruption', () => {
  const detector = new Detector()
  for (let t = 0; t <= 600; t += 20) detector.sample(t, 0, 0, 981)
  detector.sample(620, ...tap)
  detector.sample(640, 0, 0, 981)
  assert.equal(detector.sample(960, ...tap), 0)
})

test('accepts 120 and 160 ms readings around 150 ms but rejects echoes and old 300 ms pairs', () => {
  for (const gap of [120, 160]) {
    assert.deepEqual(replay({ 600: tap, [600 + gap]: tap }, 40), [[600 + gap, gap]])
  }
  for (const gap of [40, 80, 300]) {
    assert.deepEqual(replay({ 600: tap, [600 + gap]: tap }, 10), [])
  }
})

test('a 491 ms pause breaks the pair without restarting the initial warm-up', () => {
  const d = new Detector()
  for (let t = 0; t < 501; t += 40) d.sample(t, 0, 0, 981)
  d.sample(520, ...tap)
  d.sample(560, 0, 0, 981)
  d.sample(1051, 0, 0, 981)
  assert.equal(d.sample(1091, ...tap), 0)
  for (let t = 1131; t < 1251; t += 40) d.sample(t, 0, 0, 981)
  assert.equal(d.sample(1251, ...tap), 160)
  assert.equal(d.longestGap, 491)
})

test('peak records motion even if all readings are separated by gaps', () => {
  const d = new Detector()
  d.sample(0, 0, 0, 981)
  d.sample(491, 80, 0, 981)
  assert.equal(d.peakSquared, 6400)
  assert.equal(d.sample(982, 0, 0, 981), 0)
})

test('does not estimate a period for unrelated pauses or a single cluster', () => {
  const d = new Detector()
  for (const [time, size] of [[0, 12], [491, 3], [960, 12], [1450, 7], [2000, 10]]) {
    for (let i = 0; i < size; i++) {
      assert.equal(d.sample(time, i === 3 || i === 7 ? 150 : 0, 0, 981), 0)
    }
    assert.equal(d.period, 0)
  }
  assert.equal(d.bursts, false)
})

test('duplicated values in a batch do not become pinches and live timestamps resume', () => {
  const d = new Detector()
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 12; j++) assert.equal(d.sample(i * 491 + j, i * 150, 0, 981), 0)
  }
  assert.equal(d.bursts, true)
  assert.ok(d.period > 0)
  for (let t = 2020; t < 2300; t += 10) d.sample(t, 0, 0, 981)
  assert.equal(d.period, 0)
  d.sample(2300, ...tap)
  for (let t = 2310; t < 2450; t += 10) d.sample(t, 0, 0, 981)
  assert.equal(d.sample(2450, ...tap), 150)
})

test('120–200 ms is inclusive and excludes both adjacent milliseconds', () => {
  for (const gap of [100, 119, 120, 135, 150, 180, 200, 201, 210]) {
    const matches = replay({ 600: tap, [600 + gap]: tap }, 1)
    assert.deepEqual(matches, gap >= 120 && gap <= 200 ? [[600 + gap, gap]] : [])
  }
})

test('a large start movement is separate from a later pair in delayed readings', () => {
  const d = new Detector()
  const matches = []
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 12; j++) {
      const x = i === 0 && j === 2 ? 1108 : i === 5 && (j === 3 || j === 6) ? 150 : 0
      const gap = d.sample(493 * i, x, 0, 981)
      if (gap) matches.push(gap)
    }
  }
  assert.deepEqual(matches, [123])
  assert.equal(d.bursts, true)
  assert.equal(d.longestGap, 493)
  assert.equal(Math.sqrt(d.peakSquared), 1108)
})
