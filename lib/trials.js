import { Battery, Time } from '@zos/sensor'
import { LocalStorage } from '@zos/storage'

const KEY = 'black-trials-v1'
const LIMIT = 5

function percent() {
  try {
    const value = new Battery().getCurrent()
    if (Number.isFinite(value) && value >= 0 && value <= 100) return value
  } catch (error) {}
  return '?'
}

function localTime() {
  try {
    const time = new Time()
    const digits = n => (n < 10 ? '0' : '') + n
    return digits(time.getHours()) + ':' + digits(time.getMinutes())
  } catch (error) {
    return '--:--'
  }
}

// Short lines for the Zepp device log. No readings or user identifiers.
function write(line) {
  try { console.log('TWICE1 ' + line) } catch (error) {}
}

function report(row) {
  const key = 't=' + row.id
  write(key + ' end=' + row.reason + ' ms=' + row.ms + ' dark=' + row.dark +
    ' bat=' + row.before + '/' + row.after + ' pairs=' + row.pairs + ' gap=' + row.gap)
  write(key + ' n=' + row.samples + ' events=' + row.events + ' hz=' + row.hz +
    ' max=' + row.max + ' peak=' + row.peak + ' pulses=' + row.pulses +
    ' burst=' + row.burst + ' retry=' + row.retry)
}

export class TrialLog {
  constructor() {
    this.rows = []
    try {
      this.store = new LocalStorage()
      const data = JSON.parse(this.store.getItem(KEY, '[]') || '[]')
      if (Array.isArray(data)) {
        this.rows = data.filter(row => row && Number.isFinite(row.id) && typeof row.reason === 'string').slice(0, LIMIT)
      }
    } catch (error) {
      this.store = null
    }
  }

  save() {
    try {
      if (this.store) this.store.setItem(KEY, JSON.stringify(this.rows))
    } catch (error) {
      this.store = null
    }
  }

  start(id) {
    // A missing end marker is evidence of an interrupted run, not a battery reading.
    const row = {
      id, at: localTime(), before: percent(), after: '?', reason: 'unfinished',
      ms: '?', dark: '?', pairs: '?', gap: '?', samples: '?', events: '?',
      hz: '?', max: '?', peak: '?', pulses: '?', burst: '?', retry: '?'
    }
    this.rows.unshift(row)
    if (this.rows.length > LIMIT) this.rows.pop()
    this.save()
    write('t=' + id + ' start=black bat=' + row.before)
  }

  finish(reason, now, dark, detector, events, pairs, interval, retried) {
    const row = this.rows[0]
    if (!row || row.reason !== 'unfinished') return
    row.reason = reason
    row.at = localTime()
    row.after = percent()
    row.ms = now >= row.id ? now - row.id : '?'
    row.dark = dark
    row.pairs = pairs
    row.gap = interval || '-'
    row.samples = detector.samples
    row.events = events
    row.hz = detector.rateHz || '?'
    row.max = detector.longestGap
    row.peak = Math.round(Math.sqrt(detector.peakSquared))
    row.pulses = detector.pulses
    row.burst = Number(detector.bursts)
    row.retry = Number(retried)
    this.save()
    report(row)
  }

  replay() {
    // Send the newest record last so it remains visible in the phone log.
    for (let i = this.rows.length - 1; i >= 0; i--) report(this.rows[i])
  }
}
