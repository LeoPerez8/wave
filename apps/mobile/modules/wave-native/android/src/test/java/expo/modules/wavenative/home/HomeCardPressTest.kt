package expo.modules.wavenative.home

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class HomeCardPressTest {
  private val press = HomeCardPress(8)

  @Test fun holdOpensOnceAtConfiguredDelayAndReleaseDoesNothing() {
    press.down(1, 1000, 100, 0f, 0f)
    assertNull(press.timeout(1, 1099))
    assertEquals(HomePressAction.HOLD, press.timeout(1, 1100))
    assertNull(press.up(1, 1250))
  }

  @Test fun releaseBeforeQueuedTimeoutStillOpensMenuInsteadOfTickets() {
    press.down(1, 1000, 100, 0f, 0f)
    assertEquals(HomePressAction.HOLD, press.up(1, 1250))
    assertNull(press.timeout(1, 1251))
  }

  @Test fun tapAndSelectionWithoutAMenuClickOnlyOnce() {
    press.down(1, 1000, 100, 0f, 0f)
    press.move(4f, 4f)
    assertEquals(HomePressAction.TAP, press.up(1, 1099))
    assertNull(press.timeout(1, 1100))
    press.down(2, 2000, null, 0f, 0f)
    assertEquals(HomePressAction.TAP, press.up(2, 2500))
  }

  @Test fun dragCancelAndReplacedCapabilitiesSuppressBothActions() {
    press.down(1, 1000, 100, 0f, 0f)
    press.move(0f, 9f)
    press.move(0f, 0f)
    assertNull(press.timeout(1, 1100))
    assertNull(press.up(1, 1250))
    press.down(1, 2000, 100, 0f, 0f)
    press.cancel()
    assertNull(press.timeout(1, 2100))
    assertNull(press.up(1, 2250))
    press.down(1, 3000, 100, 0f, 0f)
    assertNull(press.timeout(2, 3100))
    assertNull(press.up(2, 3250))
  }
}
