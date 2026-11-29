package expo.modules.wavenative.timing

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * #1596: React Native fires JS timers on display frames, and a phone with the screen off sends
 * none, so a frame callback also runs from a timer when no frame comes in time.
 */
class FrameOrTimerTest {
  private class Fake {
    var nowMs = 5_000L
    val frames = mutableListOf<(Long) -> Unit>()
    /** Each pending timer: when it is due, and what it runs. */
    val timers = mutableListOf<Pair<Long, () -> Unit>>()
    var timersPosted = 0
    val ran = mutableListOf<Pair<String, Long>>()
    /** What the callback does when it runs: React Native's posts itself again. */
    var onRun: (String) -> Unit = {}
    val clock = FrameOrTimer<String>(
      newFrame = { onFrame ->
        object : FrameOrTimer.Posting {
          override fun post() { frames += onFrame }
          override fun cancel() { frames.remove(onFrame) }
        }
      },
      newTimer = { onTimer ->
        object : FrameOrTimer.Delayed {
          override fun post(delayMs: Long) { timersPosted++; timers += (nowMs + delayMs) to onTimer }
        }
      },
      nowNanos = { nowMs * 1_000_000 },
      fallbackMs = 250,
      run = { callback, frameTimeNanos -> ran += callback to frameTimeNanos / 1_000_000; onRun(callback) },
    )
    fun frame(at: Long) { nowMs = at; frames.toList().also { frames.clear() }.forEach { it(at * 1_000_000) } }
    /** Moves the clock to [at] and runs the timers due by then, in order. */
    fun timersUntil(at: Long) {
      while (true) {
        val next = timers.filter { it.first <= at }.minByOrNull { it.first } ?: break
        timers.remove(next)
        nowMs = next.first
        next.second()
      }
      nowMs = at
    }
  }

  @Test fun aFrameRunsTheCallbackAndTheTimerDoesNotRunItAgain() {
    val fake = Fake()
    fake.clock.post("timers")
    fake.frame(at = 5_016)
    fake.timersUntil(10_000)
    assertEquals(listOf("timers" to 5_016L), fake.ran)
    assertEquals(0, fake.timers.size)
  }

  @Test fun withNoFrameTheTimerRunsTheCallbackOnceAfterTheFallbackDelay() {
    val fake = Fake()
    fake.clock.post("timers")
    fake.timersUntil(5_249)
    assertEquals(emptyList<Pair<String, Long>>(), fake.ran)
    fake.timersUntil(5_250)
    assertEquals(listOf("timers" to 5_250L), fake.ran)
    assertEquals(0, fake.frames.size)
    fake.frame(at = 5_260)
    assertEquals(1, fake.ran.size)
  }

  /** The screen off: React Native posts its callback again each time it runs, and it keeps running. */
  @Test fun withNoFramesACallbackPostedAgainEachTimeRunsEveryFallbackDelay() {
    val fake = Fake()
    fake.onRun = { fake.clock.post(it) }
    fake.clock.post("timers")
    fake.timersUntil(6_000)
    assertEquals(listOf(5_250L, 5_500L, 5_750L, 6_000L), fake.ran.map { it.second })
  }

  /** The screen on: a frame every 16 ms runs it, and its one timer is only set again now and then. */
  @Test fun withFramesComingTheTimerIsNotPostedForEveryFrame() {
    val fake = Fake()
    var at = 5_000L
    repeat(60) {
      fake.clock.post("timers")
      at += 16
      fake.timersUntil(at - 1)
      fake.frame(at)
    }
    assertEquals(60, fake.ran.size)
    assertEquals(fake.ran.map { it.second }, (1..60).map { 5_000L + 16 * it })
    assertEquals("timers posted", true, fake.timersPosted <= 5)
  }

  @Test fun aRemovedCallbackRunsFromNeither() {
    val fake = Fake()
    fake.clock.post("timers")
    fake.clock.remove("timers")
    fake.frame(at = 5_001)
    fake.timersUntil(10_000)
    assertEquals(emptyList<Pair<String, Long>>(), fake.ran)
    assertEquals(0, fake.frames.size + fake.timers.size)
  }

  @Test fun aCallbackPostedTwiceBeforeItRunsRunsOnce() {
    val fake = Fake()
    fake.clock.post("timers")
    fake.clock.post("timers")
    fake.frame(at = 5_003)
    fake.timersUntil(10_000)
    assertEquals(listOf("timers" to 5_003L), fake.ran)
  }

  @Test fun eachCallbackHasItsOwnFrameAndTimer() {
    val fake = Fake()
    fake.clock.post("timers")
    fake.clock.post("idle")
    fake.frame(at = 5_004)
    assertEquals(setOf("timers" to 5_004L, "idle" to 5_004L), fake.ran.toSet())
  }
}
