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
    createWidget, widget: { TEXT: 1, BUTTON: 2 },
    prop: { MORE: 'more', TEXT: 'text', COLOR: 'color', VISIBLE: 'visible' },
    align: { CENTER_H: 1, CENTER_V: 2 }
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

test('waits for Start, displays one pair immediately and preserves diagnostics on Stop', t => {
  assert.ok(!motion?.running)
  tap('Low')
  tap('Start 30s')
  assert.equal(motion.mode, 2)
  assert.equal(motion.running, true)
  assert.ok(timeout >= 30000)
  for (let ms = 0; ms <= 900; ms += 20) {
    if (ms) t.mock.timers.tick(20)
    motion.reading = { x: ms === 600 || ms === 900 ? 150 : 0, y: 0, z: 981 }
    motion.listener()
  }
  assert.match(visible(), /01.*Double pinch/)
  tap('Stop')
  assert.equal(motion.running, false)
  assert.equal(timeout, null)
  tap('Stats')
  assert.match(visible(), /50 Hz/)
  assert.match(visible(), /300 ms/)
  assert.match(visible(), /150/)
  tap('Back')
  tap('Start 30s')
  assert.match(visible(), /00/)
})

for (const reason of ['screen off', 'timeout', 'exit']) {
  test('releases the sensor and display timeout on ' + reason, t => {
    tap('Start 30s')
    assert.equal(motion.mode, 1)
    if (reason === 'screen off') {
      screen.off = true
      screen.listener()
    } else if (reason === 'timeout') {
      t.mock.timers.tick(30000)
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
  tap('Start 30s')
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
    for (const mode of ['Low', 'Normal']) {
      if (mode === 'Normal') tap('Low')
      tap('Start 30s')
      motion.reading = { x: 0, y: 0, z: 981 }
      for (let i = 0; i < 1500; i++) {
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
  tap('Low')
  tap('Start 30s')
  const atDeadline = motion.listener
  const stop = t.mock.method(motion, 'stop')
  motion.getCurrent = () => assert.fail('Read a sample outside the trial')
  t.mock.timers.setTime(Date.now() + 30000)
  atDeadline()
  assert.equal(stop.mock.callCount(), 0, 'Stopped inside the sensor callback')
  t.mock.timers.tick(0)
  assert.equal(stop.mock.callCount(), 1)
  atDeadline()
  page.onDestroy()
  assert.equal(stop.mock.callCount(), 1)
  assert.equal(timeout, null)
})
