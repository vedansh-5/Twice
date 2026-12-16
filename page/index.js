import { createWidget, widget, prop, align } from '@zos/ui'
import { Accelerometer, Screen, checkSensor, FREQ_MODE_LOW, FREQ_MODE_NORMAL } from '@zos/sensor'
import { setPageBrightTime, resetPageBrightTime } from '@zos/display'
import { Detector } from '../lib/detector.js'

const MINT = 0x64ffe2
const WHITE = 0xf4faf9
const MUTED = 0xa1b9b9
const DURATION = 30000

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
  let normal = false
  let active = false
  let reading = false
  let sensor, screen, detector, clock, flash
  let started, elapsed = 0, count = 0, interval = 0

  const dial = {
    x: 7, y: 7, w: 452, h: 452, radius: 226, line_width: 6,
    start_angle: -90, end_angle: 270
  }
  const track = createWidget(widget.ARC, { ...dial, color: 0x192627 })
  const ring = createWidget(widget.ARC, { ...dial, color: MINT })
  const title = label(28, 48, 31, MINT, 'Twice')
  const total = label(68, 144, 124, WHITE, '00')
  const hint = label(209, 46, 30, MUTED, 'Double pinches')
  const live = label(277, 54, 28, MUTED)
  const summary = label(78, 50, 32, WHITE)
  const tips = [133, 178, 223, 268].map(y => label(y, 45, 28, WHITE))
  const rows = ['Rate', 'Max gap', 'Peak', 'Last pair'].map((name, i) => {
    const y = 139 + i * 47
    return [
      label(y, 45, 26, MUTED, name, 66, 125, align.LEFT),
      label(y, 45, 28, WHITE, '', 192, 208, align.RIGHT)
    ]
  })
  const mode = button(72, 270, 154, 66, 'Low', () => {
    normal = !normal
    mode.rename(normal ? 'Normal' : 'Low')
  })
  const details = button(240, 270, 154, 66, 'Guide', () => showDetails(true))
  const action = button(112, 350, 242, 74, 'Start 30s', () => {
    if (reading) showDetails(false)
    else if (active) stop()
    else start()
  }, true)
  showTimer(false)
  showDetails(false)

  function rate(duration = elapsed) {
    if (!detector || detector.samples < 2 || duration <= 0) return 0
    return Math.round(1000 * (detector.samples - 1) / duration)
  }

  function showTimer(visible) {
    track.setProperty(prop.VISIBLE, visible)
    ring.setProperty(prop.VISIBLE, visible)
    live.setProperty(prop.VISIBLE, visible)
  }

  function showDetails(visible) {
    reading = visible
    total.setProperty(prop.VISIBLE, !visible)
    hint.setProperty(prop.VISIBLE, !visible)
    mode.show(!visible)
    details.show(!visible)
    action.rename(visible ? 'Back' : 'Start 30s')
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
        ? ['No motion readings', 'received in ' + detector.mode + ' mode.', 'Rate and peak are', 'unavailable.']
        : ['On your watch hand,', 'touch thumb to index', 'twice, 300 ms apart.', 'Pause 2s. Repeat.']
      tips.forEach((tip, i) => tip.setProperty(prop.TEXT, lines[i]))
      return
    }
    summary.setProperty(prop.TEXT, count + (count === 1 ? ' pair' : ' pairs') + '   ' + detector.mode)
    const values = [
      rate() + ' Hz', detector.longestGap + ' ms',
      Math.round(Math.sqrt(detector.peakSquared)) + ' cm/s²',
      interval ? interval + ' ms' : 'None'
    ]
    rows.forEach((row, i) => row[1].setProperty(prop.TEXT, values[i]))
  }

  function onSample() {
    if (!active) return
    const now = Date.now()
    // Ignore late readings. The clock owns expiry, outside the motion callback.
    if (now - started >= DURATION) return
    const { x, y, z } = sensor.getCurrent()
    const gap = detector.sample(now, x, y, z)
    if (!gap) return
    interval = gap
    count++
    total.setProperty(prop.TEXT, (count < 10 ? '0' : '') + count)
    total.setProperty(prop.COLOR, MINT)
    hint.setProperty(prop.TEXT, 'Double pinch')
    flash = setTimeout(() => {
      flash = null
      total.setProperty(prop.COLOR, WHITE)
      updateStatus(Date.now())
    }, 550)
  }

  function onScreen() {
    if (screen.getStatus() !== 1) stop()
  }

  function updateStatus(now) {
    const receiving = detector.receiving(now)
    if (flash == null) {
      const status = !receiving ? 'Waiting for sensor' : now < detector.armedAt ? 'Hold still' : 'Ready'
      hint.setProperty(prop.TEXT, status)
    }
    const hz = receiving && detector.samples > 1 ? '   ' + rate(now - started) + ' Hz' : ''
    live.setProperty(prop.TEXT, detector.mode + hz)
  }

  function tick() {
    clock = null
    if (!active) return
    const now = Date.now()
    elapsed = now - started
    if (elapsed >= DURATION || elapsed < 0) return stop()
    const left = Math.ceil((DURATION - elapsed) / 1000)
    title.setProperty(prop.TEXT, left + 's left')
    ring.setProperty(prop.MORE, { end_angle: -90 + 360 * left / (DURATION / 1000) })
    updateStatus(now)
    clock = setTimeout(tick, Math.min(1000, DURATION - elapsed))
  }

  function start() {
    try {
      if (!checkSensor(Accelerometer)) {
        hint.setProperty(prop.TEXT, 'Sensor unavailable')
        return
      }
      sensor = new Accelerometer()
      screen = new Screen()
      detector = new Detector()
      detector.mode = normal ? 'Normal' : 'Low'
      sensor.setFreqMode(normal ? FREQ_MODE_NORMAL : FREQ_MODE_LOW)
      count = interval = elapsed = 0
      started = Date.now()
      active = true
      screen.onChange(onScreen)
      sensor.onChange(onSample)
      setPageBrightTime({ brightTime: DURATION + 1000 })
      sensor.start()
      mode.show(false)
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

  function stop(leaving = false) {
    if (!active) return
    active = false
    elapsed = Date.now() - started
    if (clock != null) clearTimeout(clock)
    if (flash != null) clearTimeout(flash)
    clock = flash = null
    sensor.offChange(onSample)
    sensor.stop()
    screen.offChange(onScreen)
    resetPageBrightTime()
    if (leaving) return
    showTimer(false)
    mode.show(true)
    details.rename('Stats')
    details.show(true)
    title.setProperty(prop.TEXT, 'Twice')
    total.setProperty(prop.COLOR, WHITE)
    const result = interval ? 'Last pair   ' + interval + ' ms' : detector.samples ? 'No pairs' : 'No samples'
    hint.setProperty(prop.TEXT, result)
    action.rename('Start 30s')
  }
  return () => stop(true)
}

Page({
  build() { this.release = buildTrial() },
  onDestroy() { if (this.release) this.release() }
})
