package expo.modules.wavenative.log

/**
 * A navigation's first frame on screen, from Android's frame timing (#1569): the first frame that
 * finished drawing after the commit JS timed, by when it finished. JS's `requestAnimationFrame`
 * after the commit fires before the UI thread has mounted and drawn the commit, so on a weak phone
 * it can be hundreds of milliseconds early.
 *
 * JS times the commit in a layout effect, after React handed the tree to the UI thread, so the
 * commit's frame may begin before that time: it is matched by its end, not its start. A short
 * frame already drawing then (a press's ripple) can answer instead, at most one frame early.
 *
 * Times are milliseconds on CLOCK_MONOTONIC (System.nanoTime, which JS's performance.now() also
 * uses on Android). Not thread-safe: [AndroidFirstFrames] serialises calls.
 */
class FirstFrames(private val report: (id: Int, drawnAtMs: Double?) -> Unit) {
  // A commit's frame can finish before its question arrives: the JS thread is the slow one.
  private val recent = ArrayDeque<Double>()
  private val waiting = LinkedHashMap<Int, Double>()

  val idle: Boolean get() = waiting.isEmpty()

  /** [id] committed at [commitAtMs]: report its first frame. A second commit of [id] is ignored. */
  fun await(id: Int, commitAtMs: Double) {
    if (id in waiting) return
    val seen = recent.firstOrNull { it > commitAtMs }
    if (seen != null) report(id, seen) else waiting[id] = commitAtMs
  }

  /** A frame finished drawing at [endMs]. */
  fun frame(endMs: Double) {
    recent.addLast(endMs)
    while (recent.size > KEPT) recent.removeFirst()
    val answered = waiting.filterValues { endMs > it }.keys.toList()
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
