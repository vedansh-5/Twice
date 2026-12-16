// Starting values for wrist trials. Zepp reports acceleration in cm/s².
const QUIET = 55
const IMPULSE = 120
const IMPACT = 750
const MAX_SAMPLE_GAP_MS = 240
const MAX_BURST_GAP_MS = 700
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
      this.last - this.groupStart <= 60 && cadence >= 25 && cadence <= 55
    const previous = this.previousPeriod
    this.previousPeriod = compact ? cadence : 0
    this.period = compact && Math.abs(cadence - previous) <= 5 ? (cadence + previous) / 2 : 0
    if (this.period) this.bursts = true
    this.groupStart = now
    this.groupSize = 0
    this.first = null
    this.quietSince = now
    if (initial) {
      this.firstReading = now
      this.armedAt = now + 500
    }
  }

  // Return the interval on a match, or zero. Keep no sample history.
  sample(now, x, y, z) {
    const elapsed = now - this.last
    const initial = this.last === null || elapsed < 0
    const reset = initial || elapsed > MAX_SAMPLE_GAP_MS
    if (reset) this.beginGroup(now, initial)
    if (this.period && now - this.groupStart > 60) {
      // A live stream resumed. Do not mix estimated and arrival times.
      this.period = this.previousPeriod = 0
      this.first = null
      this.quietSince = now
    }
    const time = this.period ? this.groupStart + this.groupSize * this.period : now
    this.groupSize++
    if (this.last !== null) this.longestGap = Math.max(this.longestGap, elapsed)
    this.last = now
    this.samples++
    const dx = x - this.x
    const dy = y - this.y
    const dz = z - this.z
    this.x = x
    this.y = y
    this.z = z
    if (initial) return 0

    // Differencing removes a constant gravity vector in any wrist orientation.
    const change = dx * dx + dy * dy + dz * dz
    this.peakSquared = Math.max(this.peakSquared, change)
    if (reset) return 0
    if (change < QUIET * QUIET) {
      if (this.quietSince === null) this.quietSince = time
      return 0
    }
    const settled = this.quietSince !== null && time - this.quietSince >= QUIET_MS
    this.quietSince = null
    if (change > IMPACT * IMPACT) {
      this.first = null
      this.armedAt = Math.max(this.armedAt, now + 300)
      return 0
    }
    if (!settled || now < this.armedAt || change < IMPULSE * IMPULSE) return 0
    if (this.first !== null) {
      const gap = Math.round(time - this.first)
      if (gap < MIN_PAIR_MS) return 0
      if (gap <= MAX_PAIR_MS) {
        this.first = null
        this.armedAt = now + 550
        return gap
      }
    }
    this.first = time
    return 0
  }
}
