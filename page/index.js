import { createWidget, widget, prop, align } from '@zos/ui'
import { Accelerometer, Screen, checkSensor, FREQ_MODE_LOW } from '@zos/sensor'
import { setPageBrightTime, resetPageBrightTime } from '@zos/display'
import { Detector, MIN_PAIR_MS, MAX_PAIR_MS } from '../lib/detector.js'

const MINT = 0x64ffe2
const WHITE = 0xf4faf9
const MUTED = 0xa1b9b9
const DURATION = 10000
const RETRY_AFTER = 2000
const WINDOW = MIN_PAIR_MS + '-' + MAX_PAIR_MS + ' ms'

function label(y, h, text_size, color, text = '', x = 0, w = 466, align_h = align.CENTER_H) {
  return createWidget(widget.TEXT, {
    x, y, w, h, text, text_size, color, align_h, align_v: align.CENTER_V
  })
}

function button(x, y, w, h, text, click_func, primary = false) {
  const options = {
    x, y, w, h, text, click_func, radius: h / 2,
    text_size: primary ? 32 : 28,
    color: primary ? 0x06251f : WHITE,
    normal_color: primary ? MINT : 0x192627,
    press_color: primary ? 0x3fbca8 : 0x30504d
  }
  const control = createWidget(widget.BUTTON, options)
  return {
    show: visible => control.setProperty(prop.VISIBLE, visible),
    rename: value => control.setProperty(prop.MORE, { ...options, text: value })
  }
}

function buildTrial() {
  let active = false
  let reading = false
  let sensorError = false
  let retried = false
  let events = 0
  let sensor, screen, detector, clock, flash
  let sampleListener, screenListener
  let started, count = 0, interval = 0

  const dial = {
    x: 7, y: 7, w: 452, h: 452, radius: 226, line_width: 6,
    start_angle: -90, end_angle: 270
  }
  const track = createWidget(widget.ARC, { ...dial, color: 0x192627 })
  const ring = createWidget(widget.ARC, { ...dial, color: MINT })
  const title = label(28, 48, 31, MINT, 'Twice')
  const total = label(68, 144, 124, WHITE, '00')
  const hint = label(209, 46, 30, MUTED, WINDOW + ' apart')
  const live = label(277, 54, 28, MUTED)
  const summary = label(78, 50, 32, WHITE)
  const tips = [133, 178, 223, 268].map(y => label(y, 45, 28, WHITE))
  const rows = ['Rate', 'Max gap', 'Peak', 'Pulses', 'Last pair'].map((name, i) => {
    const y = 128 + i * 40
    return [
      label(y, 40, 26, MUTED, name, 66, 125, align.LEFT),
      label(y, 40, 28, WHITE, '', 192, 208, align.RIGHT)
    ]
  })
  const details = button(112, 270, 242, 66, 'Guide', () => showDetails(true))
  const action = button(112, 350, 242, 74, 'Start 10s', () => {
    if (reading) showDetails(false)
    else if (active) stop()
    else start()
  }, true)
  showTimer(false)
  showDetails(false)

  function showTimer(visible) {
    track.setProperty(prop.VISIBLE, visible)
    ring.setProperty(prop.VISIBLE, visible)
    live.setProperty(prop.VISIBLE, visible)
  }

  function showDetails(visible) {
    reading = visible
    total.setProperty(prop.VISIBLE, !visible)
    hint.setProperty(prop.VISIBLE, !visible)
    details.show(!visible)
    action.rename(visible ? 'Back' : 'Start 10s')
    const measured = !!(detector && detector.samples)
    summary.setProperty(prop.VISIBLE, visible)
    tips.forEach(tip => tip.setProperty(prop.VISIBLE, visible && !measured))
    rows.forEach(row => row.forEach(cell => cell.setProperty(prop.VISIBLE, visible && measured)))
    if (!visible) {
      title.setProperty(prop.TEXT, 'Twice')
      return
    }
    title.setProperty(prop.TEXT, detector ? 'Last trial' : 'How to try')
    if (!measured) {
      summary.setProperty(prop.TEXT, detector ? 'No samples' : 'Wait for Ready')
      const lines = detector
        ? [events ? 'Invalid readings' : 'No sensor events', 'in Low mode.', 'Rate and peak are', 'unavailable.']
        : ['On your watch hand,', 'touch thumb to index', 'twice, ' + WINDOW + ' apart.', 'Keep your wrist still.']
      tips.forEach((tip, i) => tip.setProperty(prop.TEXT, lines[i]))
      return
    }
    const flow = detector.bursts ? 'Bursts' : detector.hasGaps ? 'Gaps' : 'Low'
    summary.setProperty(prop.TEXT, count + (count === 1 ? ' pair' : ' pairs') + '   ' + flow)
    const values = [
      detector.rateHz ? detector.rateHz + ' Hz' : 'Unknown', detector.longestGap + ' ms',
      Math.round(Math.sqrt(detector.peakSquared)) + ' cm/s²',
      String(detector.pulses),
      interval ? interval + ' ms' : 'None'
    ]
    rows.forEach((row, i) => row[1].setProperty(prop.TEXT, values[i]))
  }

  function onSample() {
    if (!active || sensorError) return
    events++
    const now = Date.now()
    // Ignore late readings. The clock owns expiry, outside the motion callback.
    if (now - started >= DURATION) return
    let reading
    try {
      reading = sensor.getCurrent()
    } catch (error) {
      sensorError = true
      return
    }
    if (!reading) return
    const { x, y, z } = reading
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return
    const gap = detector.sample(now, x, y, z)
    if (!gap) return
    interval = detector.period ? '~' + gap : gap
    count++
    total.setProperty(prop.TEXT, (count < 10 ? '0' : '') + count)
    total.setProperty(prop.COLOR, MINT)
    hint.setProperty(prop.TEXT, 'Double pinch')
    if (flash != null) clearTimeout(flash)
    flash = setTimeout(() => {
      flash = null
      total.setProperty(prop.COLOR, WHITE)
      updateStatus(Date.now())
    }, 550)
  }

  function updateStatus(now) {
    const receiving = detector.receiving(now)
    if (flash == null) {
      let status = 'Ready'
      if (!detector.samples) status = retried ? 'Retrying sensor' : 'Waiting for sensor'
      else if (!receiving) status = 'Sensor paused'
      else if (now < detector.armedAt || detector.learningRate) status = 'Hold still'
      else if (detector.slow(now)) status = 'Slow samples'
      hint.setProperty(prop.TEXT, status)
    }
    const hz = receiving && detector.rateHz ? '   ' + detector.rateHz + ' Hz' : ''
    live.setProperty(prop.TEXT, 'Low' + hz)
  }

  function listen() {
    const listener = () => {
      if (sampleListener === listener) onSample()
    }
    sampleListener = listener
    sensor.onChange(listener)
  }

  function tick() {
    clock = null
    if (!active) return
    const now = Date.now()
    const elapsed = now - started
    if (sensorError || elapsed >= DURATION || elapsed < 0) return stop()
    if (!detector.samples && elapsed >= RETRY_AFTER) {
      if (elapsed >= RETRY_AFTER * 2) return stop()
      if (!retried) {
        // Reattach once outside the callback. Avoid cycling the sensor or
        // extending the trial when a device delivers no usable events.
        retried = true
        try {
          sensor.offChange(sampleListener)
          listen()
        } catch (error) {
          sensorError = true
          return stop()
        }
      }
    }
    const left = Math.ceil((DURATION - elapsed) / 1000)
    title.setProperty(prop.TEXT, left + 's left')
    ring.setProperty(prop.MORE, { end_angle: -90 + 360 * left / (DURATION / 1000) })
    updateStatus(now)
    clock = setTimeout(tick, Math.min(1000 - elapsed % 1000, DURATION - elapsed))
  }

  function start() {
    try {
      if (!checkSensor(Accelerometer)) {
        hint.setProperty(prop.TEXT, 'Sensor unavailable')
        return
      }
      if (!sensor) sensor = new Accelerometer()
      if (!screen) screen = new Screen()
      detector = new Detector()
      sensorError = false
      retried = false
      count = interval = events = 0
      started = Date.now()
      active = true
      // A queued event can outlive its trial. Never read from a later trial.
      const run = detector
      screenListener = status => {
        if (!active || detector !== run) return
        if ((status == null ? screen.getStatus() : status) === 2) stop()
      }
      screen.onChange(screenListener)
      listen()
      sensor.setFreqMode(FREQ_MODE_LOW)
      setPageBrightTime({ brightTime: DURATION + 1000 })
      sensor.start()
      details.show(false)
      total.setProperty(prop.TEXT, '00')
      action.rename('Stop')
      tick()
      showTimer(true)
      hint.setProperty(prop.TEXT, 'Hold still')
    } catch (error) {
      stop()
      hint.setProperty(prop.TEXT, 'Sensor unavailable')
    }
  }

  function release(cleanup) {
    try {
      cleanup()
    } catch (error) {
      sensorError = true
    }
  }

  function stop(leaving = false) {
    if (!active) return
    active = false
    if (clock != null) clearTimeout(clock)
    if (flash != null) clearTimeout(flash)
    clock = flash = null
    // A failed detach must not skip sensor shutdown or leave the screen on.
    release(() => sensor.offChange(sampleListener))
    release(() => sensor.stop())
    release(() => screen.offChange(screenListener))
    release(resetPageBrightTime)
    if (leaving) return
    showTimer(false)
    details.rename('Stats')
    details.show(true)
    title.setProperty(prop.TEXT, 'Twice')
    total.setProperty(prop.COLOR, WHITE)
    const result = interval ? 'Last pair   ' + interval + ' ms' : detector.samples ? 'No pairs' : 'No samples'
    hint.setProperty(prop.TEXT, sensorError ? 'Sensor error' : result)
    action.rename('Start 10s')
  }
  return () => stop(true)
}

Page({
  build() { this.release = buildTrial() },
  onDestroy() { if (this.release) this.release() }
})
