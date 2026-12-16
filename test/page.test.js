import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { registerHooks } from 'node:module'
import { beforeEach, test } from 'node:test'

// Only the device boundary is simulated. Run the actual page and detector.
let page, motion, screen, widgets, timeout, available
let charge, disk, logs, storageError, displayResult
class Battery {
  getCurrent() {
    if (charge instanceof Error) throw charge
    return charge
  }
}
class Time {
  getHours() { return 8 }
  getMinutes() { return 7 }
}
class LocalStorage {
  getItem(key) {
    if (storageError) throw storageError
    return disk.get(key)
  }
  setItem(key, value) {
    if (storageError) throw storageError
    disk.set(key, value)
  }
}
class Sensor {
  onChange(fn) { this.listener = fn }
  offChange(fn) { if (fn === this.listener) this.listener = null }
}
class Accelerometer extends Sensor {
  constructor() { super(); motion = this }
  setFreqMode(mode) { this.mode = mode }
  start() { this.running = true }
  stop() { this.running = false }
  getCurrent() { return this.reading }
}
class Screen extends Sensor {
  constructor() { super(); screen = this }
  getStatus() { return this.off ? 2 : 1 }
}
function createWidget(type, options) {
  const item = {
    type, ...options, visible: true,
    setProperty(key, value) {
      if (key === 'more') Object.assign(this, value)
      else this[key] = value
    }
  }
  widgets.push(item)
  return item
}
globalThis.Page = definition => { page = definition }
globalThis.watch = {
  sensor: { Accelerometer, Battery, Time, Screen, checkSensor: () => available, FREQ_MODE_LOW: 1, FREQ_MODE_NORMAL: 2 },
  storage: { LocalStorage },
  display: {
    setPageBrightTime({ brightTime }) {
      if (displayResult === 0) timeout = brightTime
      return displayResult
    },
    resetPageBrightTime() { timeout = null; return 0 }
  },
  ui: {
    createWidget, widget: { TEXT: 1, BUTTON: 2, ARC: 3 },
    prop: { MORE: 'more', TEXT: 'text', COLOR: 'color', VISIBLE: 'visible' },
    align: { CENTER_H: 1, CENTER_V: 2, LEFT: 3, RIGHT: 4 }
  }
}
registerHooks({
  resolve(name, context, next) {
    if (!name.startsWith('@zos/')) return next(name, context)
    const key = name.slice(5)
    const code = 'export const {' + Object.keys(watch[key]) + '} = watch.' + key
    return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(code) }
  }
})
await import('../page/index.js')

function visible() {
  return widgets.filter(w => w.visible).map(w => w.text).join(' | ')
}
function tap(label) {
  const button = widgets.find(w => w.visible && w.text === label && w.click_func)
  assert.ok(button, 'Missing ' + label + ' in ' + visible())
  button.click_func(button)
}
beforeEach(t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 10000 })
  widgets = []
  disk = new Map()
  charge = 86
  logs = []
  storageError = null
  displayResult = 0
  t.mock.method(console, 'log', message => logs.push(message))
  motion = screen = timeout = null
  available = true
  page.build()
  t.after(() => page.onDestroy())
})

function darkCover() {
  return widgets.find(w => w.visible && w.click_func && w.x === 0 && w.y === 0 && w.w === 466 && w.h === 466)
}

function samples(t, length, peaks = []) {
  for (let i = 0; i < length; i++) {
    motion.reading = { x: peaks.includes(i) ? 180 : 0, y: 0, z: 981 }
    motion.listener()
    t.mock.timers.tick(40)
  }
}

test('black trial starts visibly, ignores preparation gestures, then shows a clock on the first pair', t => {
  tap('Black 10s')
  assert.equal(motion.mode, 1)
  assert.equal(timeout, 11000)
  assert.match(visible(), /Tap.*stop/)
  assert.ok(!darkCover())
  samples(t, 25, [15, 19])
  assert.equal(darkCover().normal_color, 0)
  assert.equal(darkCover().press_color, 0)
  assert.deepEqual(widgets.filter(w => w.visible), [darkCover()])
  const late = motion.listener
  charge = 85
  samples(t, 9, [4, 8])
  assert.ok(!darkCover())
  assert.match(visible(), /08:07.*Double pinch.*160 ms/)
  assert.equal(motion.running, false)
  assert.equal(timeout, null)
  late()
  tap('Stats')
  assert.match(visible(), /1 pair.*Pulses \| 2.*160 ms/)
  tap('Back')
  tap('Logs')
  assert.match(visible(), /Pinch.*86%.*85%/)
  assert.ok(logs.some(s => s.includes('TWICE1') && s.includes('pinch')))
  assert.ok(logs.every(s => s.length <= 120))
})

test('black trial never stops the sensor inside a sample callback', t => {
  tap('Black 10s')
  samples(t, 33, [29])
  const stop = t.mock.method(motion, 'stop')
  const listener = motion.listener
  motion.reading = { x: 180, y: 0, z: 981 }
  listener()
  assert.ok(!darkCover())
  assert.equal(stop.mock.callCount(), 0)
  listener()
  t.mock.timers.tick(10)
  assert.equal(stop.mock.callCount(), 1)
  assert.equal(timeout, null)
})

for (const reason of ['tap', 'timeout', 'screen', 'exit', 'paused', 'error']) {
  test('black trial releases the sensor and records ' + reason, t => {
    tap('Black 10s')
    samples(t, 25)
    const cover = darkCover()
    assert.ok(cover)
    if (reason === 'tap') cover.click_func()
    if (reason === 'timeout') samples(t, 225)
    if (reason === 'screen') screen.listener(2)
    if (reason === 'exit') page.onDestroy()
    if (reason === 'error') {
      motion.getCurrent = () => { throw new Error('read failed') }
      motion.listener()
    }
    t.mock.timers.tick(1000)
    assert.equal(motion.running, false)
    assert.equal(timeout, null)
    assert.equal(motion.listener, null)
    assert.equal(screen.listener, null)
    if (reason !== 'exit') assert.ok(!darkCover())
    assert.ok(logs.some(s => s.includes('end=' + reason)), logs.join('\n'))
    assert.equal(disk.size, 1)
  })
}

test('a silent black trial stays visible through retry and stops by four seconds', t => {
  tap('Black 10s')
  t.mock.timers.tick(2000)
  assert.ok(!darkCover())
  assert.match(visible(), /Retrying sensor/)
  t.mock.timers.tick(2000)
  assert.equal(motion.running, false)
  assert.match(visible(), /No samples/)
  assert.ok(logs.some(s => s.includes('end=silent')))
  assert.ok(logs.some(s => s.includes('dark=0')))
})

test('dark history survives reopening, caps storage at five trials and replays logs without sampling', t => {
  tap('Logs')
  assert.match(visible(), /No trials/)
  tap('Back')
  for (let i = 0; i < 6; i++) {
    charge = 86 - i
    tap('Black 10s')
    samples(t, 25)
    darkCover().click_func()
  }
  page.onDestroy()
  widgets = []
  motion = null
  page.build()
  logs = []
  tap('Logs')
  assert.match(visible(), /1 of 5.*81%.*81%/)
  assert.equal(logs.filter(s => s.includes('end=tap')).length, 5)
  for (let i = 0; i < 4; i++) tap('Older')
  assert.match(visible(), /5 of 5.*85%.*85%/)
  assert.equal(motion, null)
  tap('Back')
  assert.match(visible(), /Black 10s/)
})

test('battery and storage errors leave tap-to-stop working and show unknown readings', t => {
  storageError = new Error('unavailable')
  charge = new Error('unavailable')
  tap('Black 10s')
  samples(t, 25)
  darkCover().click_func()
  assert.equal(timeout, null)
  assert.equal(motion.running, false)
  tap('Logs')
  assert.match(visible(), /Unknown/)
  assert.ok(logs.some(s => s.includes('bat=?/?')))
})

test('buffered preparation motion cannot wake the trial, but a later split pair can', t => {
  tap('Black 10s')
  function group(delay, hits = []) {
    t.mock.timers.tick(delay)
    for (let i = 0; i < 12; i++) {
      motion.reading = { x: hits.includes(i) ? 180 : 0, y: 0, z: 981 }
      motion.listener()
    }
  }
  group(380)
  group(480)
  group(480)
  group(480)
  t.mock.timers.tick(180)
  assert.ok(darkCover())
  // At 2300 ms, the first four readings predate the black screen at 2000 ms.
  group(300, [0, 3, 10])
  assert.ok(darkCover())
  group(480, [2])
  t.mock.timers.tick(1)
  assert.ok(!darkCover())
  assert.match(visible(), /Double pinch.*~160 ms/)
  assert.ok(logs.some(s => s.includes('dark=780') && s.includes('gap=~160')))
  assert.ok(logs.some(s => s.includes('pulses=2') && s.includes('burst=1')))
})

test('a screen already off during registration cannot start the accelerometer later', t => {
  const start = t.mock.method(Accelerometer.prototype, 'start')
  const stop = t.mock.method(Accelerometer.prototype, 'stop')
  t.mock.method(Screen.prototype, 'onChange', function (listener) {
    this.listener = listener
    listener(2)
  })
  tap('Black 10s')
  assert.equal(start.mock.callCount(), 0)
  assert.equal(stop.mock.callCount(), 0)
  assert.ok(!motion.running && !motion.listener && !darkCover())
  assert.equal(timeout, null)
  assert.ok(logs.some(s => s.includes('end=screen')))
})

test('a mode error never starts or stops an idle accelerometer', t => {
  const start = t.mock.method(Accelerometer.prototype, 'start')
  const stop = t.mock.method(Accelerometer.prototype, 'stop')
  t.mock.method(Accelerometer.prototype, 'setFreqMode', () => { throw new Error('mode unavailable') })
  tap('Black 10s')
  assert.equal(start.mock.callCount(), 0)
  assert.equal(stop.mock.callCount(), 0)
  assert.equal(timeout, null)
  assert.ok(!motion.listener && !screen.listener && !darkCover())
  assert.ok(logs.some(s => s.includes('end=error')))
})

test('a rejected page timeout leaves the watch visible and the accelerometer idle', t => {
  const start = t.mock.method(Accelerometer.prototype, 'start')
  const stop = t.mock.method(Accelerometer.prototype, 'stop')
  displayResult = 1
  tap('Black 10s')
  assert.equal(start.mock.callCount(), 0)
  assert.equal(stop.mock.callCount(), 0)
  assert.match(visible(), /Sensor error.*Black 10s/)
  assert.ok(!motion.listener && !screen.listener && !darkCover())
  assert.ok(logs.some(s => s.includes('end=error')))
})

test('an interrupted trial stays unfinished with no invented end time or battery loss', () => {
  tap('Black 10s')
  assert.ok(logs.some(s => s.includes('start=black')))
  // Simulate loss of the page before the shutdown callback could run.
  widgets = []
  page.build()
  tap('Logs')
  assert.match(visible(), /Unfinished.*Battery \| Unknown.*Black \| Unknown/)
  assert.ok(logs.some(s => s.includes('end=unfinished') && s.includes('bat=86/?')))
})

test('the original screen-on trial never writes a black trial record', t => {
  tap('Start 10s')
  samples(t, 35, [27, 31])
  tap('Stop')
  assert.equal(disk.size, 0)
  assert.equal(logs.length, 0)
  tap('Logs')
  assert.match(visible(), /No trials/)
})

test('a replayed watch log round-trips through the read-only USB parser', t => {
  tap('Black 10s')
  samples(t, 28)
  charge = 85
  samples(t, 7, [3])
  motion.reading = { x: 180, y: 0, z: 981 }
  motion.listener()
  t.mock.timers.tick(1)
  tap('Logs')
  const output = execFileSync(process.execPath, ['scripts/read-trials.mjs', '--stdin'], {
    input: logs.join('\n'), encoding: 'utf8'
  })
  const runs = JSON.parse(output)
  assert.equal(runs.length, 1)
  assert.deepEqual(runs[0], {
    startedMs: 10000, end: 'pinch', durationMs: 1401, blackMs: 400,
    batteryStart: 86, batteryEnd: 85, displayedDropPoints: 1, pairs: 1,
    intervalMs: 160, estimated: false, samples: 36, events: 36, rateHz: 25,
    maxGapMs: 40, peak: 180, pulses: 2, bursts: false, retried: false
  })
})

// Offset the sensor clock and the first pinch independently. Time from the
// second pulse to removal of the cover includes waiting for a batch, but
// excludes device rendering. Never pass acquisition times to the watch.
function blackTrial(t, hz, delay, offset, gap, smooth) {
  const arrivals = [492, 495, 490, 492, 491, 495, 493, 494]
  const started = Date.now()
  const advance = ms => t.mock.timers.tick(started + ms - Date.now())
  const first = 2250 + offset
  const second = first + gap
  let seed = offset * 293 + delay + hz
  function noise() {
    seed = seed * 16807 % 2147483647
    return (seed / 2147483647 - 0.5) * 12
  }

  tap('Black 10s')
  let delivery = delay, slot = 0, batch = 0, tick = 1000
  let latency = null
  for (let i = 0; i < 5 * hz; i++) {
    const acquired = delay + i * (1000 / hz)
    if (acquired >= delivery) {
      delivery += arrivals[batch++ % arrivals.length]
      slot = 0
    }
    const now = delivery + slot++
    if (now >= tick) {
      advance(tick)
      if (tick === 2000) assert.ok(darkCover())
      tick += 1000
    }
    advance(now)
    const age = acquired - (acquired >= second ? second : first)
    const hit = age >= 0 && age < (smooth ? 80 : 50)
    const level = hit ? (smooth ? 240 * Math.sin(Math.PI * age / 80) : 180) : 0
    motion.reading = {
      x: 0.48 * level + noise(), y: 0.64 * level + noise(), z: 981 + 0.6 * level + noise()
    }
    motion.listener()
    if (now >= 2000 && !darkCover()) {
      assert.ok(acquired >= second, 'Revealed before sampling a second pinch')
      latency = now - second
      advance(now + 1)
      assert.match(visible(), /08:07.*Double pinch/)
      break
    }
  }
  if (latency === null) darkCover().click_func()
  assert.ok(!darkCover() && !motion.running && !motion.listener && !screen.listener)
  assert.equal(timeout, null)
  const reason = latency === null ? 'tap' : 'pinch'
  assert.equal(logs.filter(line => line.includes('end=' + reason)).length, 1)
  logs = []
  return latency
}

test('black trials handle grouped gestures, out-of-range controls and clean exits', t => {
  for (const gap of [Infinity, 80, 120, 130, 140, 150, 160, 170, 180, 190, 200, 260]) {
    const delays = []
    let attempts = 0
    for (const smooth of [false, true]) {
      for (const hz of [24, 25, 26]) {
        for (let delay = 0; delay < 490; delay += 35) {
          for (let offset = 0; offset < 490; offset += 10) {
            const latency = blackTrial(t, hz, delay, offset, gap, smooth)
            if (latency !== null) delays.push(latency)
            attempts++
          }
        }
      }
    }
    const name = gap === Infinity ? 'Single pinch' : gap + ' ms'
    const result = name + ' · ' + delays.length + '/' + attempts + ' simulated reveals'
    if (gap < 120 || gap > 200) {
      assert.equal(delays.length, 0, name)
      t.diagnostic(result)
      continue
    }
    assert.ok(delays.length > 0, name)
    if (gap >= 150 && gap <= 170) assert.ok(delays.length >= attempts * 0.95, name)
    if (gap === 160) assert.equal(delays.length, attempts)
    delays.sort((a, b) => a - b)
    const middle = Math.floor(delays.length / 2)
    const median = delays.length % 2 ? delays[middle] : (delays[middle - 1] + delays[middle]) / 2
    const fast = delays.filter(ms => ms < 100).length
    t.diagnostic(result + ', median ' + median + ' ms, ' + fast + ' under 100 ms')
  }
})

test('offers a guide before the first run and keeps the sensor idle while reading', () => {
  tap('Guide')
  assert.match(visible(), /Ready.*thumb.*120-200 ms/i)
  assert.doesNotMatch(visible(), /Start 10s|Stats/)
  assert.deepEqual(widgets.filter(w => w.visible && w.click_func).map(w => w.text), ['Back'])
  tap('Back')
  assert.match(visible(), /Start 10s/)
  assert.equal(motion, null)
  assert.equal(timeout, null)
})

test('counts down only during the trial and explains missing samples', t => {
  const ring = () => widgets.find(w => w.visible && w.type === watch.ui.widget.ARC && w.color === 0x64ffe2)
  assert.ok(!ring())
  tap('Start 10s')
  assert.match(visible(), /10s left.*Hold still/)
  assert.doesNotMatch(visible(), /Guide|Stats|Start 10s/)
  const startAngle = ring().end_angle
  t.mock.timers.tick(1000)
  assert.match(visible(), /9s left.*Waiting for sensor/)
  t.mock.timers.tick(1000)
  assert.match(visible(), /8s left.*Retrying sensor/)
  assert.equal(startAngle - ring().end_angle, 72)
  t.mock.timers.tick(2000)
  assert.ok(!ring())
  assert.match(visible(), /No samples/)
  tap('Stats')
  assert.match(visible(), /No samples.*No sensor events/i)
  assert.doesNotMatch(visible(), /0 Hz|0 ms/)
  tap('Back')
  tap('Start 10s')
  assert.equal(ring().end_angle, startAngle)
})

test('waits for a fresh stream before saying Ready and stops showing Ready if it stalls', t => {
  tap('Start 10s')
  motion.reading = { x: 0, y: 0, z: 981 }
  t.mock.timers.tick(950)
  motion.listener()
  t.mock.timers.tick(50)
  assert.match(visible(), /Hold still/)
  for (let i = 0; i < 10; i++) {
    motion.listener()
    t.mock.timers.tick(100)
  }
  assert.match(visible(), /Ready/)
  t.mock.timers.tick(1000)
  assert.match(visible(), /Sensor paused/)
  assert.doesNotMatch(visible(), /Ready|Hz/)
})

test('waits for Start, displays one pair immediately and preserves diagnostics on Stop', t => {
  assert.ok(!motion?.running)
  tap('Start 10s')
  assert.equal(motion.mode, 1)
  assert.equal(motion.running, true)
  assert.ok(timeout >= 10000)
  for (let ms = 0; ms <= 750; ms += 10) {
    if (ms) t.mock.timers.tick(10)
    motion.reading = { x: ms === 600 || ms === 750 ? 150 : 0, y: 0, z: 981 }
    motion.listener()
  }
  assert.match(visible(), /01.*Double pinch/)
  tap('Stop')
  assert.equal(motion.running, false)
  assert.equal(timeout, null)
  tap('Stats')
  assert.match(visible(), /1 pair.*Low/)
  assert.match(visible(), /100 Hz/)
  assert.match(visible(), /150 ms/)
  assert.match(visible(), /150 cm\/s²/)
  assert.doesNotMatch(visible(), /Start 10s/)
  tap('Back')
  tap('Start 10s')
  assert.match(visible(), /00/)
})

for (const reason of ['screen off', 'timeout', 'exit']) {
  test('releases the sensor and display timeout on ' + reason, t => {
    tap('Start 10s')
    assert.equal(motion.mode, 1)
    if (reason === 'screen off') {
      screen.off = true
      screen.listener()
    } else if (reason === 'timeout') {
      t.mock.timers.tick(10000)
    } else {
      page.onDestroy()
    }
    assert.equal(motion.running, false)
    assert.ok(!motion.listener && !screen.listener)
    assert.equal(timeout, null)
  })
}

test('reports a missing accelerometer without holding the display awake', () => {
  available = false
  tap('Start 10s')
  assert.match(visible(), /Sensor unavailable/)
  assert.ok(!motion?.running)
  assert.equal(timeout, null)
})

test('a trial with zero pairs never cancels an unassigned timer', t => {
  const clear = globalThis.clearTimeout
  globalThis.clearTimeout = handle => {
    assert.ok(handle != null, 'Missing timer ID')
    clear(handle)
  }
  try {
    for (let trial = 0; trial < 2; trial++) {
      tap('Start 10s')
      motion.reading = { x: 0, y: 0, z: 981 }
      for (let i = 0; i < 500; i++) {
        motion.listener()
        t.mock.timers.tick(20)
      }
      assert.equal(motion.running, false)
      assert.equal(timeout, null)
      assert.match(visible(), /No pairs/)
    }
  } finally {
    globalThis.clearTimeout = clear
  }
})

test('a sample at the deadline leaves shutdown to the timer, even if the sample arrives first', t => {
  tap('Start 10s')
  const atDeadline = motion.listener
  const stop = t.mock.method(motion, 'stop')
  motion.getCurrent = () => assert.fail('Read a sample outside the trial')
  t.mock.timers.setTime(Date.now() + 10000)
  atDeadline()
  assert.equal(stop.mock.callCount(), 0, 'Stopped inside the sensor callback')
  t.mock.timers.tick(0)
  assert.equal(stop.mock.callCount(), 1)
  atDeadline()
  page.onDestroy()
  assert.equal(stop.mock.callCount(), 1)
  assert.equal(timeout, null)
})

test('offers only a short Low check and stops at ten seconds', t => {
  assert.doesNotMatch(visible(), /Normal|30s/)
  assert.ok(!widgets.some(w => w.click_func && w.text === 'Low'))
  tap('Start 10s')
  assert.equal(motion.mode, 1)
  assert.equal(timeout, 11000)
  motion.reading = { x: 0, y: 0, z: 981 }
  motion.listener()
  t.mock.timers.tick(9999)
  assert.equal(motion.running, true)
  t.mock.timers.tick(1)
  assert.equal(motion.running, false)
})

test('discards late callbacks from a previous run', () => {
  tap('Start 10s')
  const lateReading = motion.listener
  const lateScreenOff = screen.listener
  tap('Stop')
  tap('Start 10s')
  motion.getCurrent = () => assert.fail('Old callback read the new sensor')
  lateReading()
  lateScreenOff(2)
  assert.equal(motion.running, true)
})

test('handles invalid readings and still releases the sensor and screen', () => {
  tap('Start 10s')
  for (const reading of [null, undefined, {x: NaN, y: 0, z: 1}, {x: 0, z: 0}]) {
    motion.reading = reading
    motion.listener()
  }
  tap('Stop')
  assert.match(visible(), /No samples/)
  assert.equal(timeout, null)
  assert.equal(motion.running, false)
})

test('a sensor read error ends the trial outside the callback', t => {
  tap('Start 10s')
  motion.getCurrent = () => { throw new Error('read failed') }
  motion.listener()
  assert.equal(motion.running, true)
  t.mock.timers.tick(1000)
  assert.equal(motion.running, false)
  assert.equal(timeout, null)
  assert.match(visible(), /Sensor error/)
})

test('still releases the sensor and display if a listener fails to detach', () => {
  tap('Start 10s')
  motion.offChange = () => { throw new Error('detach failed') }
  tap('Stop')
  assert.equal(motion.running, false)
  assert.equal(screen.listener, null)
  assert.equal(timeout, null)
  assert.match(visible(), /Sensor error/)
})

test('regular groups of readings stay visible and distinguish estimated timing', t => {
  tap('Start 10s')
  for (let batch = 0; batch < 6; batch++) {
    for (let i = 0; i < 12; i++) {
      motion.reading = { x: batch === 5 && (i === 3 || i === 7) ? 150 : 0, y: 0, z: 981 }
      motion.listener()
    }
    if (batch < 5) t.mock.timers.tick(491)
  }
  assert.match(visible(), /01.*Double pinch/)
  tap('Stop')
  tap('Stats')
  assert.match(visible(), /Bursts/)
  assert.match(visible(), /491 ms/)
  assert.match(visible(), /~164 ms/)
})

test('a sparse stream reports gaps rather than inviting a pinch it cannot see', t => {
  tap('Start 10s')
  for (const x of [0, 50, 120]) {
    motion.reading = { x, y: 0, z: 981 }
    motion.listener()
    t.mock.timers.tick(491)
  }
  assert.match(visible(), /Slow samples/)
  tap('Stop')
  tap('Stats')
  assert.match(visible(), /Gaps.*491 ms.*70 cm\/s²/)
})

test('a silent start retries the listener once and releases everything after four seconds', t => {
  tap('Start 10s')
  const listen = t.mock.method(motion, 'onChange')
  const start = t.mock.method(motion, 'start')
  const stop = t.mock.method(motion, 'stop')
  t.mock.timers.tick(1999)
  assert.equal(listen.mock.callCount(), 0)
  t.mock.timers.tick(1)
  assert.equal(listen.mock.callCount(), 1)
  assert.equal(start.mock.callCount(), 0)
  assert.equal(stop.mock.callCount(), 0)
  t.mock.timers.tick(2000)
  assert.equal(listen.mock.callCount(), 1)
  assert.equal(stop.mock.callCount(), 1)
  assert.equal(timeout, null)
  assert.equal(screen.listener, null)
  assert.equal(motion.listener, null)
})

test('ignores the retired listener and recovers on valid samples without extending the trial', t => {
  tap('Start 10s')
  const stale = motion.listener
  t.mock.timers.tick(2000)
  motion.getCurrent = () => assert.fail('retired listener')
  stale()
  motion.getCurrent = () => ({ x: 0, y: 0, z: 981 })
  for (let i = 0; i < 25; i++) {
    motion.listener()
    t.mock.timers.tick(40)
  }
  assert.match(visible(), /Ready/)
  tap('Stop')
  tap('Stats')
  assert.match(visible(), /25 Hz/)
})

test('describes invalid callbacks separately from a silent sensor', t => {
  tap('Start 10s')
  motion.reading = { x: 0, y: 0 }
  motion.listener()
  t.mock.timers.tick(2000)
  t.mock.timers.tick(2000)
  tap('Stats')
  assert.match(visible(), /Invalid readings/)
})

test('a regular stream never triggers a listener retry, including at 493 ms batch gaps', t => {
  tap('Start 10s')
  const listener = motion.listener
  for (let batch = 0; batch < 11; batch++) {
    for (let i = 0; i < 12; i++) {
      motion.reading = { x: 0, y: 0, z: 981 }
      motion.listener()
    }
    t.mock.timers.tick(493)
    assert.equal(motion.listener, listener)
    if (batch > 3) assert.match(visible(), /Ready/)
  }
})

test('waits for timing confirmation before showing Ready or a burst rate', t => {
  tap('Start 10s')
  function group(delay) {
    t.mock.timers.tick(delay)
    for (let i = 0; i < 12; i++) {
      motion.reading = { x: 0, y: 0, z: 981 }
      motion.listener()
    }
  }
  group(492)
  group(495)
  t.mock.timers.tick(13)
  assert.doesNotMatch(visible(), /Ready|Hz/)
  assert.match(visible(), /Hold still/)
  group(477)
  group(492)
  t.mock.timers.tick(31)
  assert.match(visible(), /Ready.*24 Hz/)
})

test('early Stats omits an inflated rate from a single unconfirmed group', t => {
  tap('Start 10s')
  for (let i = 0; i < 12; i++) {
    motion.reading = { x: 0, y: 0, z: 981 }
    motion.listener()
    t.mock.timers.tick(1)
  }
  tap('Stop')
  tap('Stats')
  assert.match(visible(), /Rate \| Unknown/)
  assert.doesNotMatch(visible(), /Hz/)
})

test('shows the timing window before starting and rearms after a silent trial', t => {
  assert.match(visible(), /120-200 ms/)
  tap('Start 10s')
  const sensor = motion
  t.mock.timers.tick(2000)
  t.mock.timers.tick(2000)
  assert.equal(motion.running, false)
  tap('Start 10s')
  assert.equal(motion, sensor)
  motion.reading = { x: 0, y: 0, z: 981 }
  for (let i = 0; i < 50; i++) {
    motion.listener()
    t.mock.timers.tick(40)
  }
  assert.match(visible(), /Ready.*25 Hz/)
  tap('Stop')
  assert.equal(motion.listener, null)
})

test('a listener retry error releases the sensor rather than retrying in a loop', t => {
  tap('Start 10s')
  motion.onChange = () => { throw new Error('listener unavailable') }
  t.mock.timers.tick(2000)
  assert.equal(motion.running, false)
  assert.equal(timeout, null)
  assert.match(visible(), /Sensor error/)
})

test('shows individual pulses when only one qualifying movement reached the detector', t => {
  tap('Start 10s')
  for (let i = 0; i < 25; i++) {
    motion.reading = { x: i === 16 ? 180 : 0, y: 0, z: 981 }
    motion.listener()
    t.mock.timers.tick(40)
  }
  tap('Stop')
  tap('Stats')
  assert.match(visible(), /0 pairs.*Pulses \| 1.*Last pair \| None/)
})

test('adjacent deliveries can each contain one complete pair without shortening the second flash', t => {
  tap('Start 10s')
  for (let group = 0; group < 6; group++) {
    if (group) t.mock.timers.tick(480)
    for (let i = 0; i < 12; i++) {
      const hit = (group === 4 && (i === 1 || i === 5)) || (group === 5 && (i === 7 || i === 11))
      motion.reading = { x: hit ? 170 : 0, y: 0, z: 981 }
      motion.listener()
    }
  }
  t.mock.timers.tick(100)
  assert.match(visible(), /02.*Double pinch/)
  tap('Stop')
  tap('Stats')
  assert.match(visible(), /2 pairs.*Bursts.*Pulses \| 4.*~160 ms/)
})

// Exercise the real page for an entire trial. Three synthetic pairs start
// two seconds apart, once Ready appears. Acquisition and delivery differ.
function fullTrial(t, hz, delay, reaction, gap, smooth) {
  const arrivals = [492, 495, 490, 492, 491, 495, 493, 494]
  const started = Date.now()
  tap('Start 10s')
  const total = widgets.find(w => w.text === '00' && w.visible)
  const contacts = []
  let expected = 0
  let delivery = delay, slot = 0, batch = 0, nextTick = 1000
  const advance = ms => t.mock.timers.tick(started + ms - Date.now())
  for (let i = 0; i < 10 * hz; i++) {
    const acquired = delay + i * (1000 / hz)
    if (acquired >= delivery) {
      delivery += arrivals[batch++ % arrivals.length]
      slot = 0
    }
    const now = delivery + slot++
    if (now >= 10000) break
    if (now >= nextTick) {
      advance(nextTick)
      if (nextTick === 2000) assert.match(visible(), /Ready/)
      nextTick += 1000
    }
    advance(now)
    const elapsed = acquired - 2000 - reaction
    const phase = elapsed % 2000
    const age = phase >= gap ? phase - gap : phase
    const hit = elapsed >= 0 && elapsed < 6000 && age < (smooth ? 80 : 50)
    const x = hit ? (smooth ? 240 * Math.sin(Math.PI * age / 80) : 180) : 0
    const index = 2 * Math.floor(elapsed / 2000) + Number(phase >= gap)
    if (x >= 120 && contacts[index] == null) {
      contacts[index] = acquired
      if (index % 2) {
        const sampledGap = Math.round(acquired - contacts[index - 1])
        if (sampledGap >= 120 && sampledGap <= 200) expected++
      } else {
        assert.equal(Number(total.text), expected)
      }
    }
    motion.reading = { x, y: 0, z: 981 }
    motion.listener()
  }
  advance(10000)
  assert.equal(motion.running, false)
  assert.equal(motion.listener, null)
  assert.equal(screen.listener, null)
  assert.equal(timeout, null)
  const count = Number(total.text)
  assert.equal(contacts.length, 6)
  assert.equal(count, expected)
  tap('Stats')
  assert.ok(visible().includes(count + ' pairs   Bursts'))
  tap('Back')
  return count
}

test('complete Low trials count once per sampled pair and always release the sensor', t => {
  for (const gap of [150, 160]) {
    let hits = 0, attempts = 0
    for (const hz of [24, 25, 26]) {
      for (const smooth of [false, true]) {
        for (let delay = 0; delay < 490; delay += 35) {
          for (let reaction = 0; reaction < 490; reaction += 10) {
            hits += fullTrial(t, hz, delay, reaction, gap, smooth)
            attempts += 3
          }
        }
      }
    }
    t.diagnostic(gap + ' ms, ' + hits + '/' + attempts + ' synthetic pairs counted')
  }
})
