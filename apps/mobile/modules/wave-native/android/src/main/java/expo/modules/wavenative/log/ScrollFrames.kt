package expo.modules.wavenative.log

/** On the metrics thread. Only frames in which the list moved enter the distribution. */
class ScrollFrames(private val interval: Double) {
  private var previousStart = Double.NaN
  private var previousEnd = Double.NaN
  private var elapsed = 0.0
  private var lost = 0.0

  fun frame(start: Double, end: Double) {
    if (end <= start || end <= previousEnd) return
    // With no request for a frame (a still finger), restart the clock. A blocked draw,
    // including time waiting for the UI thread, still starts at its intended vsync.
    if (previousEnd.isFinite() && (!lateFrame(start - previousStart, interval) || start <= previousEnd + interval)) {
      val gap = end - previousEnd
      elapsed += gap
      if (lateFrame(gap, interval)) lost += gap - interval
    }
    previousStart = start
    previousEnd = end
  }

  fun rate(): Double? = if (elapsed > 0) 1000 * lost / elapsed else null
}
