package expo.modules.wavenative.log

/**
 * How smoothly lists moved (#2874), on the UI thread's frames. A run is one stretch of movement: it
 * ends after [QUIET_MS] with nothing moved. Only the frame after one that moved a list is timed, so
 * a still finger adds nothing. Finished runs keep five numbers each in an array of fixed size,
 * which JS takes when it writes its summary: a frame costs a few additions and allocates nothing.
 *
 * Times are in ms on System.nanoTime's clock, as JS's performance.now(). Safe from two threads.
 */
class ScrollRuns(private val intervalMs: () -> Double) {
  private val kept = DoubleArray(KEPT * FIELDS)
  private var size = 0
  private var dropped = 0

  private var open = false
  private var start = 0.0
  private var moving = 0.0
  private var lost = 0.0
  private var longest = 0.0
  private var frames = 0
  /** The last frame that moved a list, or that followed one. */
  private var last = 0.0
  private var interval = 0.0

  /** A list moved in the frame at [at]: the next frame must come to [frame]. */
  @Synchronized fun moved(at: Double) {
    if (open && at - last > QUIET_MS) close()
    if (!open) {
      open = true
      start = at
      moving = 0.0
      lost = 0.0
      longest = 0.0
      frames = 0
      interval = intervalMs()
      last = at
    }
    // The frame just timed is this one, whose time here is rounded down to a whole ms.
    if (at - last > 1.0) last = at
  }

  /** The frame after one that moved a list began at [at]. */
  @Synchronized fun frame(at: Double) {
    if (!open || at <= last) return
    val gap = at - last
    last = at
    // The display may have changed its rate: ask only when a gap doesn't fit the one known.
    if (gap < interval * 0.75 || gap > interval * 1.25) interval = intervalMs()
    frames++
    moving += gap
    if (gap > longest) longest = gap
    if (lateFrame(gap, interval)) lost += gap - interval
  }

  /** Wave left the screen: what comes next is another run. */
  @Synchronized fun end() {
    if (open) close()
  }

  /**
   * The runs since the last call, oldest first: how many more there was no room for, then each
   * one's start, time moving, time lost to late frames, longest gap and frames timed.
   */
  @Synchronized fun take(): DoubleArray {
    if (open) close()
    val taken = DoubleArray(1 + size * FIELDS)
    taken[0] = dropped.toDouble()
    kept.copyInto(taken, 1, 0, size * FIELDS)
    size = 0
    dropped = 0
    return taken
  }

  private fun close() {
    open = false
    if (frames == 0) return
    if (size == KEPT) {
      dropped++
      return
    }
    val at = size++ * FIELDS
    kept[at] = start
    kept[at + 1] = moving
    kept[at + 2] = lost
    kept[at + 3] = longest
    kept[at + 4] = frames.toDouble()
  }

  companion object {
    const val QUIET_MS = 100.0
    const val KEPT = 256
    const val FIELDS = 5
  }
}
