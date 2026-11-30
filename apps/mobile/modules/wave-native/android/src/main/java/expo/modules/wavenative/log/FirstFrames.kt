package expo.modules.wavenative.log

/**
 * A navigation's first frame on screen, from Android's frame timing (#1569): the first frame the
 * UI thread began at or after the commit, reported by when it finished drawing. JS's
 * `requestAnimationFrame` after the commit fires before the UI thread has mounted and drawn the
 * commit, so on a weak phone it can be hundreds of milliseconds early.
 *
 * JS stamps a navigation's commit in an insertion effect, in React's mutation phase. The commit's
 * mount is scheduled when that phase ends ([scheduled], Fabric's `didScheduleMountItems`), and the
 * first frame the UI thread begins after that is the first that can draw it. A frame already
 * drawing then (an animation's, or a press's) can't, and is skipped however long it runs: on the
 * emulator, matching by a frame's end instead picked such a frame, 220 ms before the commit's. A
 * frame begun between the stamp and the mount's scheduling can't either: the mutation phase of a
 * tab switch ran past a 30 ms frame there.
 *
 * Times are milliseconds on CLOCK_MONOTONIC (System.nanoTime, which JS's performance.now() also
 * uses on Android). Not thread-safe: [AndroidFirstFrames] serialises calls.
 */
class FirstFrames(private val report: (id: Int, drawnAtMs: Double?) -> Unit) {
  private data class Frame(val startMs: Double, val endMs: Double)

  // A commit's frame can finish before its question arrives: the JS thread is the slow one.
  private val recent = ArrayDeque<Frame>()
  private val waiting = LinkedHashMap<Int, Double>()
  // When Fabric scheduled recent commits' mounts.
  private val commits = ArrayDeque<Double>()

  val idle: Boolean get() = waiting.isEmpty()

  /** A commit's mount was scheduled at [atMs] (on the JS thread, as React's commit ended). */
  fun scheduled(atMs: Double) {
    commits.addLast(atMs)
    while (commits.size > KEPT) commits.removeFirst()
  }

  /**
   * [id]'s commit was stamped at [stampMs]: report its first frame, counted from the first mount
   * scheduled since (else from the stamp). A second commit of [id] is ignored.
   *
   * With [sinceMs], nothing was stamped: [stampMs] is when JS asked, after the commit (a surface's
   * or a menu's effect, a screen's re-focus), and [sinceMs] when the step began. Its commit is the
   * last mount scheduled between the two; one scheduled later is another commit's (the surface's
   * own effect committing again). With none, it counts from [stampMs].
   */
  fun await(id: Int, stampMs: Double, sinceMs: Double? = null) {
    if (id in waiting) return
    val commitAtMs =
      if (sinceMs != null) commits.lastOrNull { it in sinceMs..stampMs } ?: stampMs
      else commits.firstOrNull { it >= stampMs } ?: stampMs
    val seen = recent.firstOrNull { it.startMs >= commitAtMs }
    if (seen != null) report(id, seen.endMs) else waiting[id] = commitAtMs
  }

  /**
   * The UI thread made [id]'s switch at [startedMs], a worklet's frame time (#1600): no commit to
   * count from, so report the first frame begun at or after it. A second question of [id] is
   * ignored.
   */
  fun awaitBegun(id: Int, startedMs: Double) {
    if (id in waiting) return
    val seen = recent.firstOrNull { it.startMs >= startedMs }
    if (seen != null) report(id, seen.endMs) else waiting[id] = startedMs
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
    commits.clear()
  }

  companion object {
    const val KEPT = 32
    /** How long after its commit a navigation waits for its frame before it's unmeasured. */
    const val WAIT_MS = 2000L
  }
}
