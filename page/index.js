import { createWidget, widget, prop, align } from '@zos/ui'
import { Accelerometer, Screen, checkSensor, FREQ_MODE_LOW, FREQ_MODE_NORMAL } from '@zos/sensor'
import { setPageBrightTime, resetPageBrightTime } from '@zos/display'
import { Detector } from '../lib/detector.js'

const MINT = 0x64ffe2
const WHITE = 0xf4faf9
const MUTED = 0xa1b9b9
const DURATION = 30000

function label(y, h, text_size, color, text = '') {
  return createWidget(widget.TEXT, {
    x: 0, y, w: 466, h, text, text_size, color,
    align_h: align.CENTER_H, align_v: align.CENTER_V
  })
}

function button(x, y, w, h, text, click_func, primary = false) {
  const options = {
    x, y, w, h, text, click_func, radius: h / 2,
    text_size: primary ? 32 : 26,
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
  let stats = false
  let sensor, screen, detector, clock, flash
  let started, elapsed = 0, count = 0, interval = 0
  let result = 'Pinch twice'

  const title = label(28, 48, 30, MINT, 'Twice')
  const total = label(68, 142, 122, WHITE, '00')
  const hint = label(208, 46, 29, MUTED, result)
  const live = label(278, 54, 28, MUTED)
  const rows = [86, 129, 172, 215].map(y => label(y, 42, 27, WHITE))
  const mode = button(81, 272, 146, 64, 'Low', () => {
    normal = !normal
    mode.rename(normal ? 'Normal' : 'Low')
  })
  const details = button(239, 272, 146, 64, 'Stats', () => showStats(!stats))
  const action = button(117, 351, 232, 74, 'Start 30s', () => active ? stop() : start(), true)

  function rate() {
    if (!detector || detector.samples < 2 || !elapsed) return 0
    return Math.round(1000 * (detector.samples - 1) / elapsed)
  }

  function showStats(visible) {
    stats = visible
    title.setProperty(prop.TEXT, visible ? 'Last trial' : 'Twice')
    total.setProperty(prop.VISIBLE, !visible)
    hint.setProperty(prop.VISIBLE, !visible)
    mode.show(!visible)
    details.rename(visible ? 'Back' : 'Stats')
    if (visible) {
      rows[0].setProperty(prop.TEXT, detector ? detector.mode + '   ' + rate() + ' Hz' : 'No samples yet')
      rows[1].setProperty(prop.TEXT, detector ? 'Max gap   ' + detector.longestGap + ' ms' : '')
      rows[2].setProperty(prop.TEXT, detector ? 'Peak   ' + Math.round(Math.sqrt(detector.peakSquared)) : '')
      rows[3].setProperty(prop.TEXT, interval ? 'Last pair   ' + interval + ' ms' : 'No pairs')
    }
    rows.forEach(row => row.setProperty(prop.VISIBLE, visible))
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
      hint.setProperty(prop.TEXT, 'Ready')
    }, 500)
  }

  function onScreen() {
    if (screen.getStatus() !== 1) stop()
  }

  function tick() {
    clock = null
    if (!active) return
    elapsed = Date.now() - started
    if (elapsed >= DURATION || elapsed < 0) return stop()
    title.setProperty(prop.TEXT, 'Twice   ' + Math.ceil((DURATION - elapsed) / 1000) + 's')
    if (!count) hint.setProperty(prop.TEXT, detector.samples ? 'Ready' : 'Waiting for sensor')
    live.setProperty(prop.TEXT, detector.mode + '   ' + rate() + ' Hz')
    clock = setTimeout(tick, Math.min(1000, DURATION - elapsed))
  }

  function start() {
    if (stats) showStats(false)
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
    mode.show(true)
    details.show(true)
    title.setProperty(prop.TEXT, 'Twice')
    total.setProperty(prop.COLOR, WHITE)
    result = interval ? 'Last pair   ' + interval + ' ms' : detector.samples ? 'No pairs' : 'No samples'
    hint.setProperty(prop.TEXT, result)
    live.setProperty(prop.TEXT, '')
    action.rename('Start 30s')
  }
  return () => stop(true)
}

Page({
  build() { this.release = buildTrial() },
  onDestroy() { if (this.release) this.release() }
})
