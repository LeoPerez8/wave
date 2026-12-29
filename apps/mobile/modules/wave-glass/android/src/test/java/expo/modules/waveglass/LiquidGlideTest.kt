package expo.modules.waveglass

import org.junit.Assert.*
import org.junit.Test

class LiquidGlideTest {
  @Test fun limitsOnlyLargePortraitFrames() {
    assertEquals(360, liquidRasterWidth(864, 1536))
    assertEquals(324, liquidRasterWidth(1080, 2400))
    assertEquals(240, liquidRasterWidth(240, 480))
    assertEquals(360, liquidRasterWidth(360, 640))
    assertEquals(1080, liquidRasterWidth(1080, 1080))
    assertEquals(1080, liquidRasterWidth(1080, 380))
  }

  @Test fun pausedDragFollowsTheNativeReturn() {
    val glide = LiquidGlide(0, 1, .4f, .472f, 0f, 550f)
    assertTrue(glide.update(.4f, false, 10))
    assertEquals(.472f, glide.amount, .001f)
    glide.update(.39f, false, 20)
    glide.update(.2f, false, 150)
    assertEquals(.236f, glide.amount, .002f)
    assertFalse(glide.update(0f, true, 290))
    assertEquals(0f, glide.amount, .001f)
  }

  @Test fun reverseDragAdvancesAtDoubleDurationEvenAfterNativeSnap() {
    val glide = LiquidGlide(1, 0, .6f, .472f, 0f, 1100f)
    glide.update(.58f, false, 10)
    assertTrue(glide.update(0f, true, 300))
    assertEquals(.736f, glide.amount, .002f)
    assertFalse(glide.update(0f, true, 600))
  }
}
