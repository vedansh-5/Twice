// Starting values for wrist trials. Zepp reports acceleration in cm/s².
const QUIET = 55
const IMPULSE = 120
const STRONG = 750
const SHOCK = 1500
const MAX_SAMPLE_GAP_MS = 240
const MAX_BURST_GAP_MS = 700
const MAX_DELIVERY_MS = 60
const COOLDOWN_MS = 550
// Three through five sample periods at 25 Hz.
export const MIN_PAIR_MS = 120
export const MAX_PAIR_MS = 200
const QUIET_MS = 35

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
    const span = this.last - this.firstReading
    return span > 0 ? Math.round(1000 * (this.samples - 1) / span) : 0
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
    const compact = !initial && this.groupSize >= 6 && span <= MAX_BURST_GAP_MS &&
      this.last - this.groupStart <= MAX_DELIVERY_MS && cadence >= 25 && cadence <= 55
    const regular = compact && Math.abs(cadence - this.previousPeriod) <= 5 &&
      Math.abs(span - this.lastSpan) <= MAX_DELIVERY_MS
    const contiguous = regular && this.period > 0
    // A steady stream can produce groups of 12 and 13 in alternation.
    // Pool complete groups before rounding the sample spacing to 1 ms.
    this.groupDuration = regular ? this.groupDuration + span : span
    this.groupReadings = regular ? this.groupReadings + this.groupSize : this.groupSize
    this.period = regular ? Math.round(this.groupDuration / this.groupReadings) : 0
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
    }
    return contiguous
  }

  nearBaseline(x, y, z) {
    const first = this.first
    const dx = x - first.x
    const dy = y - first.y
    const dz = z - first.z
    return 4 * (dx * dx + dy * dy + dz * dz) <= first.change
  }

  compatible(change) {
    const previous = this.first.change
    const larger = Math.max(previous, change)
    return larger <= STRONG * STRONG || larger <= 4 * Math.min(previous, change)
  }

  // Return the interval on a match, or zero. Keep no sample history.
  sample(now, x, y, z) {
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
    const step = this.period && !reset ? this.period : elapsed
    this.time = initial ? 0 : this.time + step
    if (reset) {
      this.first = null
      this.quietSince = this.time
    }
    this.groupSize++
    if (this.last !== null) this.longestGap = Math.max(this.longestGap, elapsed)
    this.last = now
    this.samples++
    const px = this.x, py = this.y, pz = this.z
    const dx = x - px
    const dy = y - py
    const dz = z - pz
    this.x = x
    this.y = y
    this.z = z
    if (initial) return 0

    // Differencing removes a constant gravity vector in any wrist orientation.
    const change = dx * dx + dy * dy + dz * dz
    this.peakSquared = Math.max(this.peakSquared, change)
    if (reset) return 0
    // When the second contact is the first sample after a long pause,
    // require another prompt callback to confirm grouped delivery.
    if (this.pendingGap) {
      const gap = this.pendingGap
      this.pendingGap = 0
      this.blockUntil = this.time - this.period + COOLDOWN_MS
      return gap
    }
    if (change > SHOCK * SHOCK) {
      this.first = null
      this.quietSince = null
      this.blockUntil = Math.max(this.blockUntil, this.time + 100)
      return 0
    }
    const gap = this.first ? Math.round(this.time - this.first.time) : 0
    if (gap > MAX_PAIR_MS) this.first = null
    // The release of a held movement is not a second contact. Count the
    // return sample towards settling, even if the return itself was sharp.
    const returned = this.first && this.nearBaseline(x, y, z) &&
      (change < IMPULSE * IMPULSE || !this.nearBaseline(px, py, pz))
    if (change < QUIET * QUIET || returned) {
      if (this.quietSince === null || change >= IMPULSE * IMPULSE) this.quietSince = this.time
      return 0
    }
    const settled = this.quietSince !== null && this.time - this.quietSince >= QUIET_MS
    this.quietSince = null
    if (!settled && change > STRONG * STRONG) this.first = null
    if (!settled || now < this.armedAt || this.time < this.blockUntil || change < IMPULSE * IMPULSE) return 0
    this.pulses++
    if (this.first !== null) {
      if (gap < MIN_PAIR_MS) {
        this.first = null
        return 0
      }
      if (this.nearBaseline(px, py, pz) && this.compatible(change)) {
        this.first = null
        if (boundary) {
          this.pendingGap = gap
          return 0
        }
        this.blockUntil = this.time + COOLDOWN_MS
        return gap
      }
    }
    this.first = { time: this.time, change, x: px, y: py, z: pz }
    return 0
  }
}
