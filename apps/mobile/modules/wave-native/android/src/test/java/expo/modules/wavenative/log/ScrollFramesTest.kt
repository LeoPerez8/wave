package expo.modules.wavenative.log

import org.junit.Assert.*
import org.junit.Test

class ScrollFramesTest {
  @Test fun nothingReadIsNotSmooth() {
    val scroll = ScrollFrames(10.0)
    assertNull(scroll.rate())
    scroll.frame(0.0, 4.0)
    assertNull(scroll.rate())
  }

  @Test fun aPauseDoesNotDiluteTheLossDuringMotion() {
    val scroll = ScrollFrames(10.0)
    scroll.frame(0.0, 4.0)
    scroll.frame(10.0, 14.0)
    scroll.frame(1010.0, 1014.0)
    scroll.frame(1020.0, 1044.0)
    assertEquals(500.0, scroll.rate()!!, 0.001)
  }

  @Test fun aStillFingerAloneDoesNotGiveAReading() {
    val scroll = ScrollFrames(10.0)
    scroll.frame(0.0, 4.0)
    scroll.frame(1000.0, 1004.0)
    assertNull(scroll.rate())
    scroll.frame(1010.0, 1019.0)
    assertEquals(0.0, scroll.rate()!!, 0.0)
  }

  @Test fun theSameMissedIntervalAtAnyRefreshRateCostsTheSameShare() {
    for (hz in listOf(60, 90, 120)) {
      val tick = 1000.0 / hz
      val scroll = ScrollFrames(tick)
      scroll.frame(0.0, tick)
      scroll.frame(tick, 3 * tick)
      assertEquals(500.0, scroll.rate()!!, 0.001)
    }
  }
}
