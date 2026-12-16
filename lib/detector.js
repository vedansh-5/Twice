// Starting values for wrist trials. Zepp reports acceleration in cm/s².
const QUIET = 55
const IMPULSE = 120
const IMPACT = 750
const MAX_SAMPLE_GAP_MS = 240
const MIN_PAIR_MS = 160
const MAX_PAIR_MS = 480

export class Detector {
  constructor() {
    this.last = null
    this.samples = 0
    this.longestGap = 0
    this.peakSquared = 0
  }

  receiving(now) {
    return this.last !== null && now >= this.last && now - this.last <= MAX_SAMPLE_GAP_MS
  }

  // Return the interval on a match, or zero. Keep no sample history.
  sample(now, x, y, z) {
    const elapsed = now - this.last
    const reset = !this.receiving(now)
    if (this.last !== null) this.longestGap = Math.max(this.longestGap, elapsed)
    this.last = now
    this.samples++
    const dx = x - this.x
    const dy = y - this.y
    const dz = z - this.z
    this.x = x
    this.y = y
    this.z = z
    if (reset) {
      this.first = null
      this.armedAt = now + 500
      this.quietSince = now
      return 0
    }

    // Differencing removes a constant gravity vector in any wrist orientation.
    const change = dx * dx + dy * dy + dz * dz
    if (now >= this.armedAt) this.peakSquared = Math.max(this.peakSquared, change)
    if (change < QUIET * QUIET) {
      if (this.quietSince === null) this.quietSince = now
      return 0
    }
    const settled = this.quietSince !== null && now - this.quietSince >= 60
    this.quietSince = null
    if (change > IMPACT * IMPACT) {
      this.first = null
      this.armedAt = Math.max(this.armedAt, now + 300)
      return 0
    }
    if (!settled || now < this.armedAt || change < IMPULSE * IMPULSE) return 0
    if (this.first !== null) {
      const gap = now - this.first
      if (gap < MIN_PAIR_MS) return 0
      if (gap <= MAX_PAIR_MS) {
        this.first = null
        this.armedAt = now + 550
        return gap
      }
    }
    this.first = now
    return 0
  }
}
