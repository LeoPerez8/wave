package expo.modules.waveglass

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LiquidPagesTest {
  @Test fun aDragShowsThePageOnItsOwnSide() {
    assertEquals(4, liquidBeside(page = 3, dragPage = 3, amount = .2f))
    assertEquals(2, liquidBeside(page = 3, dragPage = 3, amount = -1f))
    assertEquals(-1, liquidBeside(page = 0, dragPage = 0, amount = -.2f))
  }

  @Test fun atRestOrOnceThePageHasTurnedNoOtherIsShown() {
    assertNull(liquidBeside(page = 3, dragPage = 3, amount = 0f))
    assertNull(liquidBeside(page = 3, dragPage = 3, amount = Float.NaN))
    assertNull(liquidBeside(page = 4, dragPage = 3, amount = 1f))
  }
}
