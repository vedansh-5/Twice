import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { beforeEach, test } from 'node:test'

// Only the device boundary is simulated. Run the actual page and detector.
let page, motion, screen, widgets, timeout, available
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
  sensor: { Accelerometer, Screen, checkSensor: () => available, FREQ_MODE_LOW: 1, FREQ_MODE_NORMAL: 2 },
  display: {
    setPageBrightTime({ brightTime }) { timeout = brightTime; return 0 },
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
  motion = screen = timeout = null
  available = true
  page.build()
  t.after(() => page.onDestroy())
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
