import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

function read(...lines) {
  const output = execFileSync(process.execPath, ['scripts/read-trials.mjs', '--stdin'], {
    input: lines.join('\n'), encoding: 'utf8'
  })
  return JSON.parse(output)
}

const id = 'TWICE1 t=1797416920123 '
const end = id + 'end=pinch ms=3110 dark=1109 bat=86/85 pairs=1 gap=~160'
const sensor = id + 'n=74 events=75 hz=25 max=492 peak=711 pulses=2 burst=1 retry=0'

test('reads only tagged summaries and joins repeated or reordered Zepp log lines', () => {
  const rows = read('other app', 'Device: ' + sensor, '<node text="' + end + '"/>', end, 'private content')
  assert.deepEqual(rows, [{
    startedMs: 1797416920123, end: 'pinch', durationMs: 3110, blackMs: 1109,
    batteryStart: 86, batteryEnd: 85, displayedDropPoints: 1,
    pairs: 1, intervalMs: 160, estimated: true, samples: 74, events: 75, rateHz: 25,
    maxGapMs: 492, peak: 711, pulses: 2, bursts: true, retried: false
  }])
})

test('missing and unchanged percentages never become a zero-drain claim', () => {
  for (const battery of ['86/86', '?/86', '86/?', '104/0', '85/86']) {
    const [result] = read(end.replace('86/85', battery))
    assert.equal(result.displayedDropPoints, null)
    assert.equal(result.samples, null)
  }
  assert.equal(read(end.replace('86/85', '1/0'))[0].displayedDropPoints, 1)
})

test('keeps partial runs separate and filters unrelated or unstructured output', () => {
  assert.deepEqual(read('misc', 'other TWICE1 text', 'TWICE1 t=123 private=detail'), [])
  const rows = read(end, id + 'start=black bat=86', 'TWICE1 t=1797416980123 start=black bat=85')
  assert.equal(rows.length, 2)
  assert.equal(rows[0].end, 'pinch')
  assert.equal(rows[1].end, 'start-only')
  assert.equal(rows[1].batteryEnd, null)
  assert.equal(rows[1].displayedDropPoints, null)
})
