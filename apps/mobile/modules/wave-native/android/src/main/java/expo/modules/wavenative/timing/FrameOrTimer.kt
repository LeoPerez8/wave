package expo.modules.wavenative.timing

/**
 * Runs each posted callback on the next display frame or, when no frame comes within
 * [fallbackMs], from a timer: whichever comes first, once (#1596).
 *
 * React Native fires JS timers on frames. A phone with the screen off sends Wave no frames, even
 * while the headless task runs, so without the timer no `setTimeout` fires until the screen is on
 * again: downloads' decisions, the Magic Queue's next batch and every other background JS wait.
 * The timer runs on uptime, so it needs the CPU awake, as whoever holds the runtime keeps it
 * (the download service's and the player's wake locks).
 *
 * With frames coming, a frame always comes first. React Native posts its callback again on every
 * frame, so a callback's frame and timer are made once and reused, and one timer per callback is
 * pending at a time, set again for what is left of the wait when it finds a newer post.
 *
 * Safe from any thread. [run] is called outside this class's lock, since React Native's
 * Choreographer holds its own while it posts.
 */
class FrameOrTimer<C : Any>(
  /** Makes what posts its function to the next display frame, and cancels that. */
  private val newFrame: (onFrame: (frameTimeNanos: Long) -> Unit) -> Posting,
  /** Makes what posts its function after a delay. */
  private val newTimer: (onTimer: () -> Unit) -> Delayed,
  /** The clock frame times are on (`System.nanoTime`). */
  private val nowNanos: () -> Long,
  private val fallbackMs: Long,
  private val run: (callback: C, frameTimeNanos: Long) -> Unit,
) {
  interface Posting { fun post(); fun cancel() }
  interface Delayed { fun post(delayMs: Long) }

  private inner class Entry(val callback: C) {
    /** When it was posted and not yet run or removed; null when it isn't waiting. */
    var postedAtNanos: Long? = null
    var timerPending = false
    val frame = newFrame { frameTimeNanos -> fire(this, frameTimeNanos) }
    val timer = newTimer { timerFired(this) }
  }

  private val entries = HashMap<C, Entry>()

  fun post(callback: C) {
    synchronized(entries) {
      val entry = entries.getOrPut(callback) { Entry(callback) }
      if (entry.postedAtNanos != null) return
      entry.postedAtNanos = nowNanos()
      entry.frame.post()
      if (!entry.timerPending) {
        entry.timerPending = true
        entry.timer.post(fallbackMs)
      }
    }
  }

  fun remove(callback: C) {
    synchronized(entries) {
      val entry = entries[callback] ?: return
      if (entry.postedAtNanos == null) return
      entry.postedAtNanos = null
      entry.frame.cancel()
    }
  }

  private fun fire(entry: Entry, frameTimeNanos: Long) {
    synchronized(entries) {
      if (entry.postedAtNanos == null) return
      entry.postedAtNanos = null
    }
    run(entry.callback, frameTimeNanos)
  }

  private fun timerFired(entry: Entry) {
    val now = nowNanos()
    synchronized(entries) {
      val postedAt = entry.postedAtNanos
      if (postedAt == null) { entry.timerPending = false; return }
      val leftMs = fallbackMs - (now - postedAt) / 1_000_000
      if (leftMs > 0) { entry.timer.post(leftMs); return }
      entry.timerPending = false
      entry.postedAtNanos = null
      entry.frame.cancel()
    }
    run(entry.callback, now)
  }
}
