import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

function fromPixel() {
  const adb = (...args) => execFileSync(process.env.ADB || 'adb', ['-d', ...args], {
    encoding: 'utf8', timeout: 10000, maxBuffer: 2 * 1024 * 1024
  })
  // Read only matching lines from the Zepp process. No persistent collector.
  const app = 'com.huami.watch.hmwatchmanager'
  const pid = adb('shell', 'pidof -s ' + app + ' || true').trim()
  let text = ''
  if (/^\d+$/.test(pid)) {
    text = adb('shell', "logcat -d -v raw --pid=" + pid + " -e 'TWICE1 t=[0-9]+'")
  }
  // Some builds only show watch logs on the Zepp developer log page.
  const focus = adb('shell', 'dumpsys window | grep mCurrentFocus || true')
  if (focus.includes(app + '/') && /LogActivity|LogListActivity/i.test(focus)) {
    text += '\n' + adb('exec-out', 'uiautomator', 'dump', '/dev/tty')
  }
  return text
}

const number = (v, max = Number.MAX_SAFE_INTEGER) =>
  /^\d+(\.\d+)?$/.test(v) && Number(v) <= max ? Number(v) : null
const flag = v => v === '1' ? true : v === '0' ? false : null

function decode(text) {
  const runs = new Map()
  for (const [, stamp, fields] of text.matchAll(/TWICE1 t=(\d{1,14})((?: [a-z]+=[\w?.~/-]+)+)/g)) {
    const data = Object.fromEntries(fields.trim().split(' ').map(field => field.split('=')))
    const prev = runs.get(stamp) || {}
    if (data.start === 'black' && prev.end) continue
    if (data.start !== 'black' && !data.end && !data.n) continue
    runs.set(stamp, { ...prev, ...data })
  }
  const rows = []
  for (const [stamp, r] of runs) {
    const [before, after] = (r.bat || '').split('/').map(v => number(v, 100))
    const gap = r.gap || ''
    const outcomes = ['pinch', 'tap', 'timeout', 'screen', 'exit', 'error', 'silent', 'invalid', 'paused', 'unfinished']
    const end = outcomes.includes(r.end) ? r.end : r.start ? 'start-only' : 'partial'
    rows.push({
      startedMs: Number(stamp), end, durationMs: number(r.ms), blackMs: number(r.dark),
      batteryStart: before, batteryEnd: after ?? null,
      displayedDropPoints: before != null && after != null && before > after ? before - after : null,
      pairs: number(r.pairs), intervalMs: number(gap.replace(/^~/, '')), estimated: gap.startsWith('~'),
      samples: number(r.n), events: number(r.events), rateHz: number(r.hz), maxGapMs: number(r.max),
      peak: number(r.peak), pulses: number(r.pulses), bursts: flag(r.burst), retried: flag(r.retry)
    })
  }
  return rows.sort((a, b) => a.startedMs - b.startedMs)
}

const source = process.argv.includes('--stdin') ? readFileSync(0, 'utf8') : fromPixel()
console.log(JSON.stringify(decode(source), null, 2))
