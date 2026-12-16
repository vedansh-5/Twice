import assert from 'node:assert/strict'
import test from 'node:test'
import { Detector } from '../lib/detector.js'

// Compare the same ordered readings delivered individually and in groups.
// Locations are sample indices relative to a group after the timing warm-up.
function replay(pulses, { size = 12, period = 480, live = false, gap = period,
                           peak = 1378, jitter = 0, groups = 12 } = {}) {
  const detector = new Detector()
  const pairs = []
  let time = 0
  for (let group = 0; group < groups; group++) {
    if (group > 0) time += group === 9 ? gap : group === 1 && period === 480 ? 492 : period
    for (let i = 0; i < size; i++) {
      const index = (group - 8) * size + i
      const x = group === 0 && i === 2 ? peak : pulses[index] || 0
      const stamp = live ? (group * size + i) * period / size : time + i * jitter
      const match = detector.sample(stamp, x, 0, 981)
      if (match) pairs.push(match)
    }
  }
  return { pairs, detector }
}

test('a 160 ms pair counts once at all 12 offsets, including the first and last samples', () => {
  const grouped = []
  for (let offset = 0; offset < 12; offset++) {
    const values = { [offset]: 160, [offset + 4]: 160 }
    assert.deepEqual(replay(values, { live: true }).pairs, [160])
    const { pairs, detector } = replay(values)
    assert.equal(detector.rateHz, 25)
    assert.equal(detector.longestGap, 492)
    assert.equal(detector.peakSquared, 1378 ** 2)
    grouped.push(pairs)
  }
  assert.deepEqual(grouped, Array(12).fill([160]))
})

test('preserves both edges of the timing window across a regular boundary', () => {
  for (const steps of [2, 3, 4, 5, 6]) {
    for (let i = 0; i < 12; i++) {
      const { pairs } = replay({ [i]: 160, [i + steps]: 160 }, { jitter: 2 })
      assert.deepEqual(pairs, steps >= 3 && steps <= 5 ? [steps * 40] : [], 'offset ' + i + ', steps ' + steps)
    }
  }
})

test('matches a four-sample interval at the observed Low delivery rates', () => {
  for (const [size, period] of [[12, 492], [13, 495]]) {
    for (let i = 0; i < size; i++) {
      const { pairs } = replay({ [i]: 160, [i + 4]: 155 }, { size, period })
      assert.deepEqual(pairs, [Math.round(4 * period / size)], 'offset ' + i)
    }
  }
})

test('an irregular arrival, dropped group or clock reset breaks a pending pair', () => {
  for (const gap of [320, 600, 960, -20]) {
    assert.deepEqual(replay({ 10: 160, 14: 160 }, { gap }).pairs, [])
  }
})

test('a lone sample after regular groups cannot complete a pair', () => {
  const { detector } = replay({ 8: 160 }, { groups: 9 })
  const arrival = detector.last + 480
  assert.equal(detector.sample(arrival, 160, 0, 981), 0)
  assert.equal(detector.sample(arrival + 40, 0, 0, 981), 0)
})

test('resuming live delivery keeps the cooldown without adding another batch of delay', () => {
  const { pairs, detector } = replay({ 7: 160, 11: 160 }, { groups: 9 })
  assert.deepEqual(pairs, [160])
  const last = detector.last
  const live = []
  for (let step = 1; step <= 22; step++) {
    const echo = step === 5 || step === 9
    const nextPair = step === 16 || step === 20
    const match = detector.sample(last + 40 * step, echo || nextPair ? 160 : 0, 0, 981)
    if (match) live.push([step, match])
  }
  assert.deepEqual(live, [[20, 160]])
})

test('a spike does not suppress a later, separate pair in the same batch', () => {
  for (const spike of [1378, 7087]) {
    assert.deepEqual(replay({ 1: spike, 6: 160, 10: 160 }).pairs, [160])
  }
})

test('two comparable strong pulses can count after a quiet return to baseline', () => {
  for (const live of [true, false]) {
    assert.deepEqual(replay({ 10: 1150, 14: 1378 }, { live }).pairs, [160])
  }
})

test('rejects big isolated spikes, mismatched amplitudes, held steps and shaking', () => {
  for (const values of [
    { 10: 1378 }, { 10: 7087, 14: 7087 }, { 10: 1378, 14: 160 },
    { 10: 160, 14: 1378 }, { 10: 160, 12: 7087, 14: 160 },
    { 10: 1100, 11: 1100, 12: 1100, 13: 1100 },
    { 10: 1100, 11: -1100, 12: 950, 13: -950, 14: 1200 }
  ]) {
    for (const live of [false, true]) assert.deepEqual(replay(values, { live }).pairs, [])
  }
})

test('a held movement and its release are one motion at any strength', () => {
  for (const level of [150, -320, 750, 1150]) {
    for (const width of [3, 4, 5]) {
      const readings = {}
      for (let i = 0; i < width; i++) readings[9 + i] = level
      for (const live of [true, false]) assert.deepEqual(replay(readings, { live }).pairs, [])
    }
  }
})

test('a return to baseline between two wider pulses preserves the onset interval', () => {
  for (const live of [true, false]) {
    for (const tail of [180, -100, 65]) {
      for (let i = 0; i < 12; i++) {
        const pulses = { [i]: 180, [i + 1]: tail, [i + 3]: 180, [i + 4]: tail }
        const { pairs, detector } = replay(pulses, { live })
        assert.deepEqual(pairs, [120], 'offset ' + i + ', tail ' + tail)
        assert.equal(detector.pulses, 2)
      }
    }
  }
})

test('a fast train of pulses cannot count every other pulse as a pair', () => {
  for (const live of [true, false]) {
    assert.deepEqual(replay({ 6: 150, 8: 150, 10: 150, 12: 150, 14: 150 }, { live }).pairs, [])
  }
})

test('an abrupt jolt within the first pulse breaks the pair', () => {
  for (const live of [true, false]) {
    assert.deepEqual(replay({ 8: 160, 9: -950, 12: 160 }, { live }).pairs, [])
  }
})

test('a contact can build across two readings without lowering the threshold', () => {
  for (const live of [true, false]) {
    for (let i = 0; i < 12; i++) {
      const pulses = { [i]: 80, [i + 1]: 180, [i + 4]: 80, [i + 5]: 180 }
      const { pairs, detector } = replay(pulses, { live })
      assert.deepEqual(pairs, [160], 'offset ' + i)
      assert.equal(detector.pulses, 2)
      assert.deepEqual(replay({ [i]: 80, [i + 1]: 110, [i + 4]: 80, [i + 5]: 110 }, { live }).pairs, [])
    }
  }
})

test('a tapering release crossing baseline cannot erase the first contact', () => {
  for (const live of [true, false]) {
    const { pairs, detector } = replay({ 10: 240, 11: 115, 12: -10, 14: 230 }, { live })
    assert.deepEqual(pairs, [160])
    assert.equal(detector.pulses, 2)
  }
})

test('continuous swings and repeating steps do not provide a quiet start', () => {
  for (const live of [true, false]) {
    for (const frequency of [2, 4, 5, 6, 7, 8]) {
      const swing = {}, steps = {}
      for (let i = -96; i < 48; i++) {
        const phase = (i + 96) * frequency / 25
        swing[i] = 440 * Math.sin(2 * Math.PI * phase)
        steps[i] = phase % 1 < 0.5 ? 180 : 0
      }
      for (const readings of [swing, steps]) {
        assert.deepEqual(replay(readings, { live, peak: readings[-94] }).pairs, [], frequency + ' Hz')
      }
    }
  }
})

test('a sustained sequence of evenly spaced taps needs a pause before a new gesture', () => {
  for (const live of [true, false]) {
    for (const interval of [3, 4, 5]) {
      const taps = {}
      for (let i = -96; i < 14; i += interval) taps[i] = 170
      taps[27] = taps[31] = 170
      const { pairs, detector } = replay(taps, { live, peak: 0 })
      assert.deepEqual(pairs, [160])
      assert.equal(detector.pulses, 2)
    }
  }
})
