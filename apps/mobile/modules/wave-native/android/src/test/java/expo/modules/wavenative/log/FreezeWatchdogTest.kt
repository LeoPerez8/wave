package expo.modules.wavenative.log

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The freeze watch runs only while Wave is on screen, so background playback never wakes up for it. */
class FreezeWatchdogTest {
  /** What the watchdog runs about once a second while it ticks; null while it doesn't. */
  private var ticking: Runnable? = null
  private var started = 0
  private var now = 0L

  private val watchdog = FreezeWatchdog({ now }) { tick ->
    ticking = tick
    started++
    ({ ticking = null })
  }

  /** Pings posted to the watched thread, which answers each at once. */
  private var pings = 0

  init {
    watchdog.watch(FreezeWatch("main", 3_000, { now }, { ping -> pings++; ping.run(); true }))
  }

  private fun seconds(count: Int) = repeat(count) {
    now += 1_000
    ticking?.run()
  }

  @Test
  fun nothingTicksBeforeWaveShows() {
    seconds(10)

    assertNull(ticking)
    assertEquals(0, pings)
  }

  @Test
  fun whileWaveShowsTheThreadsArePingedEverySecond() {
    watchdog.activityStarted()

    seconds(5)

    assertEquals(5, pings)
  }

  @Test
  fun inTheBackgroundItStopsTicking() {
    watchdog.activityStarted()
    seconds(2)

    watchdog.activityStopped()
    seconds(60)

    assertNull(ticking)
    assertEquals(2, pings)
  }

  @Test
  fun goingFromOneOfWavesScreensToAnotherKeepsItTicking() {
    watchdog.activityStarted()
    // The next activity starts before the one it covers stops.
    watchdog.activityStarted()
    watchdog.activityStopped()
    seconds(3)

    assertEquals(1, started)
    assertEquals(3, pings)
  }

  @Test
  fun comingBackStartsItAgain() {
    watchdog.activityStarted()
    watchdog.activityStopped()

    watchdog.activityStarted()
    seconds(2)

    assertEquals(2, started)
    assertEquals(2, pings)
  }

  @Test
  fun aWatchThatEndsIsNoLongerPinged() {
    val js = FreezeWatch("JS", 3_000, { now }, { ping -> pings += 100; ping.run(); true })
    val unwatch = watchdog.watch(js)
    watchdog.activityStarted()
    seconds(1)

    unwatch()
    seconds(1)

    assertEquals(1 + 100 + 1, pings)
  }
  @Test
  fun backgroundingDiscardsQueuedAnswersEvenBeforeTheNextTick() {
    val queue = ArrayDeque<Runnable>()
    var hitches = 0
    val unwatch = watchdog.watch(FreezeWatch("JS", 3_000, { now }, { queue.addLast(it); true }, hitch = { hitches++ }))
    watchdog.activityStarted()
    seconds(1)
    watchdog.activityStopped()
    now += 800
    queue.removeFirst().run()
    assertEquals(0, hitches)
    watchdog.activityStarted()
    seconds(1)
    assertEquals(1, queue.size)
    unwatch()
    now += 800
    queue.removeFirst().run()
    assertEquals(0, hitches)
    watchdog.activityStopped()
    assertNull(ticking)
  }

  @Test
  fun aStuckThreadIsNoPauseWhileTheWatchdogTicks() {
    watchdog.activityStarted()
    seconds(40)

    assertEquals(0L, watchdog.pausedMs(1_000, 35_000))
  }

  /** The next tick comes [ms] after the last one. */
  private fun tickAfter(ms: Long) {
    now += ms
    ticking?.run()
  }

  @Test
  fun aBusyPhonesLateTicksAreNoPause() {
    watchdog.activityStarted()
    seconds(3)
    // JS works for 2.9 s from here; one tick comes 500 ms late, the next 1.9 s late.
    tickAfter(1_500)
    tickAfter(2_900)
    seconds(1)

    assertEquals(0L, watchdog.pausedMs(3_050, 5_950))
    assertEquals(0L, watchdog.pausedMs(0, now))
    now += 2_900
    assertEquals(0L, watchdog.pausedMs(0, now))
  }

  @Test
  fun onlyWhatPassesTheNormalWaitForATickIsAPause() {
    watchdog.activityStarted()
    seconds(3)
    now += 33_900

    // The tick was due at 4,000: until then nothing says the process had stopped.
    assertEquals(32_900L, watchdog.pausedMs(3_200, 36_900))
    ticking?.run()
    seconds(5)
    assertEquals(32_900L, watchdog.pausedMs(3_200, 36_900))
    assertEquals(0L, watchdog.pausedMs(37_000, 41_000))
  }

  @Test
  fun aWatchdogThatFailedSaysNothingOfAPause() {
    watchdog.watch(FreezeWatch("JS", 3_000, { now }, { throw IllegalStateException("no queue") }))
    watchdog.activityStarted()
    seconds(1)
    assertNull(ticking)
    now += 10_000
    assertEquals(0L, watchdog.pausedMs(0, now))

    // Another of Wave's screens starts it again: Wave was on screen all along.
    watchdog.activityStarted()
    assertEquals(0L, watchdog.pausedMs(0, now))
    seconds(1)
    now += 5_000
    watchdog.activityStopped()
    watchdog.activityStopped()
    val left = now
    now += 4_000
    assertEquals(4_000L, watchdog.pausedMs(0, now))
    watchdog.activityStarted()
    assertEquals(4_000L, watchdog.pausedMs(0, left + 4_000))
  }

  @Test
  fun offScreenNothingSaysTheProcessRan() {
    watchdog.activityStarted()
    seconds(3)
    watchdog.activityStopped()
    now += 10_000
    assertEquals(9_000L, watchdog.pausedMs(4_000, 13_000))

    watchdog.activityStarted()
    seconds(3)
    assertEquals(9_000L, watchdog.pausedMs(4_000, 13_000))
  }
}
