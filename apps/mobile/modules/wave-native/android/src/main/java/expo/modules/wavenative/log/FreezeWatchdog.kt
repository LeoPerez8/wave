package expo.modules.wavenative.log

import java.util.concurrent.CopyOnWriteArrayList

/**
 * Ticks Wave's [FreezeWatch]es about once a second while Wave is on screen (one
 * of its activities is started), and not otherwise: in the background, with
 * music playing and the screen off, nothing wakes up for them.
 *
 * [repeat] runs the tick [TICK_MS] after the last one ended, off the watched threads, until the
 * function it returns is called. [clock] is the watches' (`SystemClock.uptimeMillis`).
 *
 * Its ticks also say when Wave's process ran at all (#2735): a thread that works or waits leaves
 * them going, while Android freezing or suspending the process stops them too ([pausedMs]).
 */
class FreezeWatchdog(private val clock: () -> Long, private val repeat: (Runnable) -> () -> Unit) {
  private val watches = CopyOnWriteArrayList<FreezeWatch>()
  private var startedActivities = 0
  private var stop: (() -> Unit)? = null

  /** The last tick, or the ticking's start. */
  private var heardAt = 0L
  /** When Wave left the screen; null while it's on it ([startedActivities]) or never was. */
  private var leftAt: Long? = null
  /** The latest spans the process is known not to have run, oldest first. */
  private val silences = ArrayDeque<LongRange>()

  /** Watches [watch] until the returned function is called. */
  fun watch(watch: FreezeWatch): () -> Unit {
    watches.add(watch)
    return { synchronized(this) { watches.remove(watch); watch.reset() } }
  }

  /** One of Wave's activities started: Wave is on screen. */
  @Synchronized
  fun activityStarted() {
    val now = clock()
    startedActivities++
    // Off screen until now: nothing says the process ran.
    leftAt?.let { silent(it..now) }
    leftAt = null
    if (stop != null) return
    heardAt = now
    stop = repeat(Runnable(::tick))
  }

  /** One of Wave's activities stopped: once none is started, Wave is in the background. */
  @Synchronized
  fun activityStopped() {
    if (startedActivities == 0) return
    startedActivities--
    if (startedActivities > 0) return
    halt()
    leftAt = clock()
  }

  @Synchronized
  private fun halt() {
    if (stop != null) heard()
    stop?.invoke()
    stop = null
    for (watch in watches) watch.reset()
  }

  /** The process runs now. */
  private fun heard() {
    val now = clock()
    late(now)?.let(::silent)
    heardAt = now
  }

  /**
   * The suspension a tick missing until [now] proves, or null. Its thread waits [TICK_MS] anyway, so
   * only what follows counts; and a busy phone also runs a tick late, so one counts from [LATE_MS] on.
   */
  private fun late(now: Long): LongRange? =
    if (now - heardAt >= TICK_MS + LATE_MS) heardAt + TICK_MS..now else null

  private fun silent(span: LongRange) {
    silences.addLast(span)
    if (silences.size > KEPT_SILENCES) silences.removeFirst()
  }

  /**
   * How much of [from]..[to] (the watches' clock) the process is known not to have run: Android
   * suspended it ([late]), or Wave was off screen. In doubt it counts as run, so a real freeze is
   * never taken for a pause (#2735).
   */
  @Synchronized
  fun pausedMs(from: Long, to: Long): Long {
    val now = clock()
    // Asked before the first tick after a pause, that silence is still open.
    // A watchdog that failed ([tick]) knows of no pause: only leaving the screen counts then.
    val open = leftAt?.let { it..now } ?: if (stop == null) null else late(now)
    return (silences + listOfNotNull(open)).sumOf { maxOf(0L, minOf(it.last, to) - maxOf(it.first, from)) }
  }

  @Synchronized
  private fun tick() {
    if (startedActivities == 0) return
    heard()
    try {
      for (watch in watches) watch.tick()
    } catch (error: Exception) {
      WaveLog.w(FreezeWatch.TAG, "The freeze watch failed", error)
      halt()
    }
  }

  companion object {
    const val TICK_MS = 1_000L

    /** Later than a busy phone runs a tick. */
    private const val LATE_MS = 2_000L
    private const val KEPT_SILENCES = 16
  }
}
