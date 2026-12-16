// Starting values for wrist trials. Zepp reports acceleration in cm/s².
const QUIET = 55
const IMPULSE = 120
const STRONG = 750
const SHOCK = 1500
const MAX_SAMPLE_GAP_MS = 240
const MAX_BURST_GAP_MS = 700
const MAX_DELIVERY_MS = 60
const COOLDOWN_MS = 550
const MAX_RISE_MS = 55
// Three through five sample periods at 25 Hz.
export const MIN_PAIR_MS = 120
export const MAX_PAIR_MS = 200
const QUIET_MS = 35

function distanceSquared(x, y, z, base) {
  const dx = x - base.x
  const dy = y - base.y
  const dz = z - base.z
  return dx * dx + dy * dy + dz * dz
}

export class Detector {
  constructor() {
    this.firstReading = null
    this.last = null
    this.samples = 0
    this.longestGap = 0
    this.peakSquared = 0
    this.period = 0
    this.previousPeriod = 0
    this.groupSize = 0
    this.bursts = false
    this.pendingGap = 0
    this.pulses = 0
    this.blockUntil = 0
  }

  get rateHz() {
    if (this.period) return Math.round(1000 / this.period)
    if (this.learningRate) return 0
    const span = this.last - this.firstReading
    return span > 0 ? Math.round(1000 * (this.samples - 1) / span) : 0
  }

  get compactGroup() {
    return this.groupSize >= 6 && this.last - this.groupStart <= MAX_DELIVERY_MS
  }

  get learningRate() {
    return !this.period && this.compactGroup
  }

  receiving(now) {
    return this.last !== null && now >= this.last && now - this.last <= MAX_BURST_GAP_MS
  }

  get hasGaps() {
    return this.longestGap > MAX_SAMPLE_GAP_MS
  }

  slow(now) {
    return !this.period && (now - this.last > MAX_SAMPLE_GAP_MS ||
      (this.hasGaps && this.groupSize < 2))
  }

  // No hardware timestamp is exposed. Estimate spacing only when two
  // consecutive groups arrived in tight clusters at similar average rates.
  beginGroup(now, initial) {
    const span = initial ? 0 : now - this.groupStart
    const cadence = initial ? 0 : span / this.groupSize
    const compact = !initial && this.compactGroup && span <= MAX_BURST_GAP_MS &&
      cadence >= 25 && cadence <= 55
    const regular = compact && Math.abs(cadence - this.previousPeriod) <= 5 &&
      Math.abs(span - this.lastSpan) <= MAX_DELIVERY_MS
    const contiguous = regular && this.period > 0
    // Each delivered group covers the interval before its arrival. The
    // first group has no known start, so use it only to confirm batching.
    if (regular) {
      this.groupDuration = (contiguous ? this.groupDuration : 0) + this.lastSpan
      this.groupReadings = (contiguous ? this.groupReadings : 0) + this.groupSize
      this.period = Math.round(this.groupDuration / this.groupReadings)
    } else {
      this.period = 0
    }
    this.previousPeriod = compact ? cadence : 0
    this.lastSpan = span
    if (this.period) this.bursts = true
    this.groupStart = now
    this.groupSize = 0
    this.pendingGap = 0
    if (initial) {
      this.firstReading = now
      this.armedAt = now + 500
      this.blockUntil = 0
      this.lastMotion = 0
    }
    return contiguous
  }

  compatible(change) {
    const previous = this.first.change
    const larger = Math.max(previous, change)
    return larger <= STRONG * STRONG || larger <= 4 * Math.min(previous, change)
  }

  // Return the interval on a match, or zero. Keep only the previous
  // reading and the resting points for a possible contact and pair.
  sample(now, x, y, z, listenFrom = 0) {
    const elapsed = now - this.last
    const initial = this.last === null || elapsed < 0
    const boundary = initial || elapsed > MAX_SAMPLE_GAP_MS
    let reset = boundary && !this.beginGroup(now, initial)
    if (this.period && !boundary && (now - this.groupStart > MAX_DELIVERY_MS || elapsed > 20)) {
      // A live stream resumed. Do not mix estimated and arrival times.
      this.period = this.previousPeriod = 0
      this.pendingGap = 0
      reset = true
    }
    // Keep the cooldown on a continuous timeline even when live readings
    // resume. Only trusted group boundaries advance by one sample.
    const step = this.period || elapsed
    this.time = initial ? 0 : this.time + step
    // A batch received just after the screen went black can still contain
    // preparation movements. Use its estimated acquisition time to gate it.
    const captured = this.period
      ? this.groupStart - Math.max(0, this.lastSpan - (this.groupSize + 1) * this.period)
      : now
    if (captured < listenFrom) {
      this.pendingGap = 0
      reset = true
    }
    if (reset) {
      this.first = null
      this.quietSince = this.time
    }
    this.groupSize++
    if (this.last !== null) this.longestGap = Math.max(this.longestGap, elapsed)
    this.last = now
    this.samples++
    // Peak always describes adjacent readings, including across pauses.
    const change = initial ? 0 : distanceSquared(x, y, z, this)
    this.peakSquared = Math.max(this.peakSquared, change)
    let match = 0
    if (reset) {
      this.rise = null
      if (this.period && change >= QUIET * QUIET) this.lastMotion = this.time
    } else {
      match = this.detect(now, x, y, z, change, boundary)
    }
    this.x = x
    this.y = y
    this.z = z
    return match
  }

  detect(now, x, y, z, change, boundary) {
    const rise = this.rise
    this.rise = null
    // When the second contact is the first sample after a long pause,
    // require another prompt callback to confirm grouped delivery.
    if (this.pendingGap) {
      const gap = this.pendingGap
      this.pendingGap = 0
      this.blockUntil = this.time - this.period + COOLDOWN_MS
      return gap
    }
    // Allow a fresh gesture after one clear interval. Repeated contacts
    // at the target cadence should not keep restarting the detector.
    const still = this.time - this.lastMotion > MAX_PAIR_MS
    if (change >= QUIET * QUIET && change <= SHOCK * SHOCK) this.lastMotion = this.time
    // A contact may cross the threshold on the next sample. Measure from
    // the resting point, without accumulating slow motion over time.
    let base = this
    if (rise && this.time > rise.time && this.time - rise.time <= MAX_RISE_MS && change <= SHOCK * SHOCK) {
      const total = distanceSquared(x, y, z, rise)
      if (total >= IMPULSE * IMPULSE) {
        change = total
        base = rise
      }
    }
    if (change > SHOCK * SHOCK) {
      this.first = null
      this.quietSince = null
      this.blockUntil = Math.max(this.blockUntil, this.time + 100)
      return 0
    }
    const gap = this.first ? Math.round(this.time - this.first.time) : 0
    if (gap > MAX_PAIR_MS) this.first = null
    const before = this.first ? distanceSquared(base.x, base.y, base.z, this.first) : 0
    const after = this.first ? distanceSquared(x, y, z, this.first) : 0
    const nearRest = !this.first || 4 * before <= this.first.change
    const settled = base === rise || (this.quietSince !== null && this.time - this.quietSince >= QUIET_MS)
    const ready = settled && now >= this.armedAt && this.time >= this.blockUntil &&
      (this.first !== null || still || base === rise)
    if (ready && nearRest && change >= QUIET * QUIET && change < IMPULSE * IMPULSE) {
      this.rise = { time: this.time, x: base.x, y: base.y, z: base.z }
    }
    // The release of a held movement is not a second contact. Count the
    // return sample towards settling, even if the return itself was sharp.
    const returned = this.first && 4 * after <= this.first.change &&
      (change < IMPULSE * IMPULSE || after < before)
    if (change < QUIET * QUIET || returned) {
      if (this.quietSince === null || change >= IMPULSE * IMPULSE) this.quietSince = this.time
      return 0
    }
    this.quietSince = null
    if (!settled && change > STRONG * STRONG) this.first = null
    if (!ready || change < IMPULSE * IMPULSE) return 0
    this.pulses++
    if (this.first !== null) {
      if (gap < MIN_PAIR_MS) {
        this.first = null
        return 0
      }
      if (nearRest && this.compatible(change)) {
        this.first = null
        if (boundary) {
          this.pendingGap = gap
          return 0
        }
        this.blockUntil = this.time + COOLDOWN_MS
        return gap
      }
    }
    this.first = { time: this.time, change, x: base.x, y: base.y, z: base.z }
    return 0
  }
}
