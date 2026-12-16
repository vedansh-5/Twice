import { createWidget, widget, prop, align } from '@zos/ui'
import { Accelerometer, Screen, checkSensor, FREQ_MODE_LOW } from '@zos/sensor'
import { setPageBrightTime, resetPageBrightTime } from '@zos/display'
import { Detector, MIN_PAIR_MS, MAX_PAIR_MS } from '../lib/detector.js'
import { TrialLog } from '../lib/trials.js'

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
    text_size: primary && w > 200 ? 32 : 28,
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
  let black = false, darkAt = null, revealed = null, journal
  let sensorStarted = false, pageHeld = false
  let logIndex = 0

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
  const names = ['Rate', 'Max gap', 'Peak', 'Pulses', 'Last pair']
  const rows = names.map((name, i) => {
    const y = 128 + i * 40
    return [
      label(y, 40, 26, MUTED, name, 66, 125, align.LEFT),
      label(y, 40, 28, WHITE, '', 192, 208, align.RIGHT)
    ]
  })
  const details = button(65, 258, 161, 65, 'Guide', () => showDetails(true))
  const logs = button(240, 258, 161, 65, 'Logs', () => {
    if (!journal) journal = new TrialLog()
    journal.replay()
    showLog(0)
  })
  const normal = button(65, 335, 161, 70, 'Start 10s', () => start(false))
  const dark = button(240, 335, 161, 70, 'Black 10s', () => start(true), true)
  const older = button(65, 335, 161, 70, 'Older', () => showLog(logIndex + 1))
  const back = button(240, 335, 161, 70, 'Back', () => showDetails(false), true)
  const action = button(112, 350, 242, 74, 'Stop', () => {
    if (reading) showDetails(false)
    else if (active) stop('tap')
  }, true)
  // One opaque, full-screen touch target. The OS display stays awake.
  const cover = createWidget(widget.BUTTON, {
    x: 0, y: 0, w: 466, h: 466, radius: 0, text: '',
    normal_color: 0x000000, press_color: 0x000000,
    click_func: () => { if (active && darkAt !== null && revealed === null) stop('tap') }
  })
  cover.setProperty(prop.VISIBLE, false)
  showTimer(false)
  showDetails(false)

  function showHome(visible) {
    details.show(visible)
    logs.show(visible)
    normal.show(visible)
    dark.show(visible)
  }

  function mask(hidden) {
    title.setProperty(prop.VISIBLE, !hidden)
    total.setProperty(prop.VISIBLE, !hidden)
    hint.setProperty(prop.VISIBLE, !hidden)
    action.show(!hidden)
    showTimer(!hidden)
    cover.setProperty(prop.VISIBLE, hidden)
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
    showHome(!visible)
    back.show(false)
    older.show(false)
    action.show(visible)
    if (visible) action.rename('Back')
    const measured = !!(detector && detector.samples)
    summary.setProperty(prop.VISIBLE, visible)
    tips.forEach(tip => tip.setProperty(prop.VISIBLE, visible && !measured))
    rows.forEach(row => row.forEach(cell => cell.setProperty(prop.VISIBLE, visible && measured)))
    if (!visible) {
      title.setProperty(prop.TEXT, revealed === null ? 'Twice' : 'Woke at')
      return
    }
    title.setProperty(prop.TEXT, detector ? 'Last trial' : 'How to try')
    if (!measured) {
      summary.setProperty(prop.TEXT, detector ? 'No samples' : 'Ready or black')
      const lines = detector
        ? [events ? 'Invalid readings' : 'No sensor events', 'in Low mode.', 'Rate and peak are', 'unavailable.']
        : ['Keep your wrist still.', 'Touch thumb to index', 'twice, ' + WINDOW + ' apart.', 'Tap black to stop.']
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
    setRows(names, values)
  }

  function setRows(keys, values) {
    rows.forEach((row, i) => {
      row[0].setProperty(prop.TEXT, keys[i])
      row[1].setProperty(prop.TEXT, values[i])
    })
  }

  function showLog(index) {
    showDetails(true)
    const entries = journal.rows
    logIndex = index % (entries.length || 1)
    const row = entries[logIndex]
    tips.forEach(tip => tip.setProperty(prop.VISIBLE, false))
    rows.forEach(line => line.forEach(cell => cell.setProperty(prop.VISIBLE, !!row)))
    title.setProperty(prop.TEXT, row ? (logIndex + 1) + ' of ' + entries.length : 'Logs')
    if (!row) {
      summary.setProperty(prop.TEXT, 'No trials')
      tips[1].setProperty(prop.TEXT, 'Start with Black 10s')
      tips[1].setProperty(prop.VISIBLE, true)
      return
    }
    const reason = row.reason.charAt(0).toUpperCase() + row.reason.slice(1)
    summary.setProperty(prop.TEXT, reason + '   ' + row.at)
    const seconds = ms => Number.isFinite(ms) ? (ms / 1000).toFixed(2) + ' s' : 'Unknown'
    setRows(['Battery', 'Black', 'Total', 'Pulses', 'Last pair'], [
      row.before === '?' || row.after === '?' ? 'Unknown' : row.before + '% to ' + row.after + '%',
      seconds(row.dark), seconds(row.ms), String(row.pulses),
      row.gap === '-' ? 'None' : row.gap === '?' ? 'Unknown' : row.gap + ' ms'
    ])
    if (entries.length > 1) {
      action.show(false)
      older.show(true)
      back.show(true)
    }
  }

  function onSample() {
    if (!active || sensorError || revealed !== null) return
    events++
    const now = Date.now()
    // Ignore late readings. The clock owns expiry, outside the motion callback.
    if (now < started || now - started >= DURATION) return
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
    const listenFrom = black ? (darkAt === null ? Infinity : darkAt) : 0
    const gap = detector.sample(now, x, y, z, listenFrom)
    if (!gap) return
    interval = detector.period ? '~' + gap : gap
    count++
    if (black) {
      revealed = now
      // Reveal immediately. Sensor shutdown and storage stay outside this callback.
      cover.setProperty(prop.VISIBLE, false)
      hint.setProperty(prop.TEXT, 'Double pinch')
      hint.setProperty(prop.VISIBLE, true)
      const run = detector
      flash = setTimeout(() => {
        if (!active || detector !== run) return
        flash = null
        stop('pinch')
      }, 1)
      return
    }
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
      if (now - started < 1000) status = 'Hold still'
      else if (!detector.samples) status = retried ? 'Retrying sensor' : 'Waiting for sensor'
      else if (!receiving) status = 'Sensor paused'
      else if (now < detector.armedAt || detector.learningRate) status = 'Hold still'
      else if (detector.slow(now)) status = 'Slow samples'
      if (black && status === 'Ready') {
        darkAt = now
        mask(true)
        return
      }
      hint.setProperty(prop.TEXT, status)
    }
    const hz = receiving && detector.rateHz ? '   ' + detector.rateHz + ' Hz' : ''
    live.setProperty(prop.TEXT, black ? 'Tap black to stop' : 'Low' + hz)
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
    if (revealed !== null) return stop('pinch')
    if (sensorError || elapsed < 0) return stop('error')
    if (elapsed >= DURATION) return stop('timeout')
    if (darkAt !== null && !detector.receiving(now)) return stop('paused')
    if (!detector.samples && elapsed >= RETRY_AFTER) {
      if (elapsed >= RETRY_AFTER * 2) return stop(events ? 'invalid' : 'silent')
      if (!retried) {
        // Reattach once outside the callback. Avoid cycling the sensor or
        // extending the trial when a device delivers no usable events.
        retried = true
        try {
          sensor.offChange(sampleListener)
          listen()
        } catch (error) {
          sensorError = true
          return stop('error')
        }
      }
    }
    if (darkAt === null) {
      const left = Math.ceil((DURATION - elapsed) / 1000)
      title.setProperty(prop.TEXT, left + 's left')
      ring.setProperty(prop.MORE, { end_angle: -90 + 360 * left / (DURATION / 1000) })
      updateStatus(now)
    }
    clock = setTimeout(tick, Math.min(1000 - elapsed % 1000, DURATION - elapsed))
  }

  function start(useBlack) {
    if (active || reading) return
    try {
      if (!checkSensor(Accelerometer)) {
        hint.setProperty(prop.TEXT, 'Sensor unavailable')
        return
      }
      if (!sensor) sensor = new Accelerometer()
      if (!screen) screen = new Screen()
      detector = new Detector()
      black = useBlack
      darkAt = revealed = null
      sensorError = false
      retried = false
      sensorStarted = pageHeld = false
      sampleListener = null
      count = interval = events = 0
      started = Date.now()
      if (black) {
        if (!journal) journal = new TrialLog()
        journal.start(started)
      }
      active = true
      // A queued event can outlive its trial. Never read from a later trial.
      const run = detector
      screenListener = status => {
        if (!active || detector !== run) return
        if ((status == null ? screen.getStatus() : status) === 2) stop('screen')
      }
      screen.onChange(screenListener)
      if (!active) return
      if (screen.getStatus() === 2) return stop('screen')
      listen()
      sensor.setFreqMode(FREQ_MODE_LOW)
      const result = setPageBrightTime({ brightTime: DURATION + 1000 })
      pageHeld = result === 0
      if (black && result !== 0) return stop('error')
      sensorStarted = true
      sensor.start()
      if (!active) return
      showHome(false)
      total.setProperty(prop.TEXT, '00')
      total.setProperty(prop.COLOR, WHITE)
      action.rename('Stop')
      action.show(true)
      showTimer(true)
      hint.setProperty(prop.TEXT, 'Hold still')
      tick()
    } catch (error) {
      stop('error')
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

  function stop(reason) {
    if (!active) return
    active = false
    const stopped = Date.now()
    if (clock != null) clearTimeout(clock)
    if (flash != null) clearTimeout(flash)
    clock = flash = null
    // A failed detach must not skip sensor shutdown or leave the screen on.
    if (sampleListener) release(() => sensor.offChange(sampleListener))
    if (sensorStarted) release(() => sensor.stop())
    release(() => screen.offChange(screenListener))
    if (pageHeld) release(resetPageBrightTime)
    sensorStarted = pageHeld = false
    if (black) {
      const end = revealed === null ? stopped : revealed
      const duration = darkAt === null ? 0 : Math.max(0, end - darkAt)
      journal.finish(sensorError ? 'error' : reason, stopped, duration, detector, events, count, interval, retried)
    }
    if (reason === 'exit') return
    if (darkAt !== null) mask(false)
    showTimer(false)
    details.rename('Stats')
    action.show(false)
    showHome(true)
    const woke = revealed !== null
    title.setProperty(prop.TEXT, woke ? 'Woke at' : 'Twice')
    total.setProperty(prop.COLOR, woke ? MINT : WHITE)
    if (woke) total.setProperty(prop.TEXT, journal.rows[0].at)
    const result = interval ? 'Last pair   ' + interval + ' ms' : detector.samples ? 'No pairs' : 'No samples'
    let message = woke ? 'Double pinch   ' + interval + ' ms' : result
    if (reason === 'paused') message = 'Sensor paused'
    if (reason === 'error' || sensorError) message = 'Sensor error'
    hint.setProperty(prop.TEXT, message)
  }
  return () => stop('exit')
}

Page({
  build() { this.release = buildTrial() },
  onDestroy() { if (this.release) this.release() }
})
