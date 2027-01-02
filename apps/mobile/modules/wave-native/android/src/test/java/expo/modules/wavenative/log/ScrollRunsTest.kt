package expo.modules.wavenative.log

import org.junit.Assert.*
import org.junit.Test

class ScrollRunsTest {
  private var interval = 10.0
  private var asked = 0
  private val runs = ScrollRuns { asked++; interval }

  /** Frames from [from], each [gaps] after the last, a list moving in all but the final one. */
  private fun scroll(from: Double, vararg gaps: Double): Double {
    var at = from
    runs.moved(at)
    gaps.forEachIndexed { i, gap ->
      at += gap
      runs.frame(at)
      if (i < gaps.size - 1) runs.moved(at)
    }
    return at
  }

  private fun assertRuns(dropped: Int, vararg expected: List<Double>) {
    val taken = runs.take()
    assertEquals(dropped.toDouble(), taken[0], 0.0)
    assertEquals(expected.toList(), taken.drop(1).chunked(ScrollRuns.FIELDS))
  }

  @Test fun aRunAddsUpWhatItsLateFramesLost() {
    scroll(1000.0, 10.0, 10.0, 15.0, 40.0, 10.0)
    assertRuns(0, listOf(1000.0, 85.0, 30.0, 40.0, 5.0))
    assertRuns(0)
  }

  @Test fun aStillFingerInTheMiddleLosesNothingAndStaysInTheRun() {
    val stopped = scroll(1000.0, 10.0, 10.0)
    scroll(stopped + 80, 10.0, 10.0)
    assertRuns(0, listOf(1000.0, 40.0, 0.0, 10.0, 4.0))
  }

  @Test fun aQuietStretchEndsTheRun() {
    val stopped = scroll(1000.0, 10.0)
    scroll(stopped + 101, 30.0)
    assertRuns(0, listOf(1000.0, 10.0, 0.0, 10.0, 1.0), listOf(1111.0, 30.0, 20.0, 30.0, 1.0))
  }

  @Test fun leavingTheScreenEndsTheRunAndALateCallbackAddsNothing() {
    runs.moved(1000.0)
    runs.frame(1010.0)
    runs.end()
    runs.frame(5000.0)
    assertRuns(0, listOf(1000.0, 10.0, 0.0, 10.0, 1.0))
  }

  @Test fun aFrameTimeRoundedDownToTheMillisecondKeepsTheExactOne() {
    runs.moved(1000.0)
    runs.frame(1010.7)
    runs.moved(1010.0)
    runs.frame(1020.7)
    assertEquals(20.7, runs.take()[2], 0.001)
  }

  @Test fun theDisplaysRateIsAskedAgainOnlyWhenAGapDoesNotFit() {
    scroll(1000.0, 10.0, 10.0, 10.0)
    assertEquals(1, asked)
    interval = 20.0
    scroll(1030.0, 20.0, 20.0)
    assertEquals(2, asked)
    assertRuns(0, listOf(1000.0, 70.0, 0.0, 20.0, 5.0))
  }

  @Test fun anUnknownRateSaysNothingIsLate() {
    interval = 0.0
    scroll(1000.0, 10.0, 90.0)
    assertRuns(0, listOf(1000.0, 100.0, 0.0, 90.0, 2.0))
  }

  @Test fun theRunsKeptAreBoundedAndTheRestCounted() {
    repeat(ScrollRuns.KEPT + 3) { scroll(it * 1000.0, 10.0) }
    val taken = runs.take()
    assertEquals(3.0, taken[0], 0.0)
    assertEquals(1 + ScrollRuns.KEPT * ScrollRuns.FIELDS, taken.size)
    assertRuns(0)
  }
}
