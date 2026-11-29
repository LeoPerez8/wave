package expo.modules.wavenative.log

/**
 * A navigation's first frame on screen, from Android's frame timing (#1569): the first frame the
 * UI thread began at or after the commit, reported by when it finished drawing. JS's
 * `requestAnimationFrame` after the commit fires before the UI thread has mounted and drawn the
 * commit, so on a weak phone it can be hundreds of milliseconds early.
 *
 * JS stamps a route's commit in an insertion effect, before React hands the tree to the UI thread,
 * so a frame begun after it is the first that can mount it. A frame already drawing then (an
 * animation's, or a press's) can't, and is skipped however long it runs: on the emulator, matching
 * by a frame's end instead picked such a frame, 220 ms before the commit's.
 *
 * Times are milliseconds on CLOCK_MONOTONIC (System.nanoTime, which JS's performance.now() also
 * uses on Android). Not thread-safe: [AndroidFirstFrames] serialises calls.
 */
class FirstFrames(private val report: (id: Int, drawnAtMs: Double?) -> Unit) {
  private data class Frame(val startMs: Double, val endMs: Double)

  // A commit's frame can finish before its question arrives: the JS thread is the slow one.
  private val recent = ArrayDeque<Frame>()
  private val waiting = LinkedHashMap<Int, Double>()

  val idle: Boolean get() = waiting.isEmpty()

  /** [id] committed at [commitAtMs]: report its first frame. A second commit of [id] is ignored. */
  fun await(id: Int, commitAtMs: Double) {
    if (id in waiting) return
    val seen = recent.firstOrNull { it.startMs >= commitAtMs }
    if (seen != null) report(id, seen.endMs) else waiting[id] = commitAtMs
  }

  /** The UI thread began a frame at [startMs]; it finished drawing at [endMs]. */
  fun frame(startMs: Double, endMs: Double) {
    recent.addLast(Frame(startMs, endMs))
    while (recent.size > KEPT) recent.removeFirst()
    val answered = waiting.filterValues { startMs >= it }.keys.toList()
    for (id in answered) {
      waiting.remove(id)
      report(id, endMs)
    }
  }

  /** [id]'s wait ran out without a frame: it's unmeasured. */
  fun expire(id: Int) {
    if (waiting.remove(id) != null) report(id, null)
  }

  /** Wave left the screen: nothing waiting will be drawn, and old frames match nothing new. */
  fun clear() {
    for (id in waiting.keys.toList()) expire(id)
    recent.clear()
  }

  companion object {
    const val KEPT = 32
    /** How long after its commit a navigation waits for its frame before it's unmeasured. */
    const val WAIT_MS = 2000L
  }
}
