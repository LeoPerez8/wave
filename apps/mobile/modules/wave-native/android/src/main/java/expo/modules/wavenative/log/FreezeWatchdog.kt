package expo.modules.wavenative.log

import java.util.concurrent.CopyOnWriteArrayList

/**
 * Ticks Wave's [FreezeWatch]es about once a second while Wave is on screen (one
 * of its activities is started), and not otherwise: in the background, with
 * music playing and the screen off, nothing wakes up for them.
 *
 * [repeat] runs the tick about once a second, off the watched threads, until the
 * function it returns is called. [clock] is the watches' (`SystemClock.uptimeMillis`).
 *
 * Its ticks also say when Wave's process ran at all (#2735): a thread that works or waits leaves
 * them going, while Android freezing or suspending the process stops them too ([pausedMs]).
 */
class FreezeWatchdog(private val clock: () -> Long, private val repeat: (Runnable) -> () -> Unit) {
  private val watches = CopyOnWriteArrayList<FreezeWatch>()
  private var startedActivities = 0
  private var stop: (() -> Unit)? = null

  /** The last tick, or when Wave left the screen: from then on nothing says the process ran. */
  private var heardAt = 0L
  /** The latest spans with no tick, oldest first. */
  private val silences = ArrayDeque<LongRange>()

  /** Watches [watch] until the returned function is called. */
  fun watch(watch: FreezeWatch): () -> Unit {
    watches.add(watch)
    return { synchronized(this) { watches.remove(watch); watch.reset() } }
  }

  /** One of Wave's activities started: Wave is on screen. */
  @Synchronized
  fun activityStarted() {
    startedActivities++
    if (stop != null) return
    heard(0)
    stop = repeat(Runnable(::tick))
  }

  /** One of Wave's activities stopped: once none is started, Wave is in the background. */
  @Synchronized
  fun activityStopped() {
    if (startedActivities > 0) startedActivities--
    if (startedActivities == 0) halt()
  }

  @Synchronized
  private fun halt() {
    if (stop != null) heard(FreezeWatch.PAUSED_TICK_MS)
    stop?.invoke()
    stop = null
    for (watch in watches) watch.reset()
  }

  /** The process runs now; the span since it was last heard is a silence from [leastMs] on. */
  private fun heard(leastMs: Long) {
    val now = clock()
    if (now - heardAt >= leastMs) {
      silences.addLast(heardAt..now)
      if (silences.size > KEPT_SILENCES) silences.removeFirst()
    }
    heardAt = now
  }

  /**
   * How much of [from]..[to] (the watches' clock) passed with no tick: the process was suspended,
   * or Wave was off screen. A tick over [FreezeWatch.PAUSED_TICK_MS] late counts, so ordinary
   * lateness doesn't.
   */
  @Synchronized
  fun pausedMs(from: Long, to: Long): Long {
    val now = clock()
    // Asked before the first tick after a pause, that silence is still open.
    val open = if (stop == null || now - heardAt >= FreezeWatch.PAUSED_TICK_MS) listOf(heardAt..now) else emptyList()
    return (silences + open).sumOf { maxOf(0L, minOf(it.last, to) - maxOf(it.first, from)) }
  }

  @Synchronized
  private fun tick() {
    if (startedActivities == 0) return
    heard(FreezeWatch.PAUSED_TICK_MS)
    try {
      for (watch in watches) watch.tick()
    } catch (error: Exception) {
      WaveLog.w(FreezeWatch.TAG, "The freeze watch failed", error)
      halt()
    }
  }

  private companion object {
    const val KEPT_SILENCES = 16
  }
}
