package expo.modules.waveglass

import org.junit.Assert.*
import org.junit.Test

class LiquidGlideTest {
  @Test fun rapidReversalsReanchorOnlyWhenCrossingTheOrigin() {
    var right = liquidFromRight(1000, 1150, 1000f, true, true)
    assertFalse(right)
    right = liquidFromRight(1150, 1030, 1000f, false, right)
    assertFalse(right)
    right = liquidFromRight(1030, 970, 1000f, false, right)
    assertTrue(right)
    right = liquidFromRight(970, 990, 1000f, false, right)
    assertTrue(right)
    assertFalse(liquidFromRight(990, 1030, 1000f, false, right))
  }

  @Test fun releaseKeepsRequestingFramesUntilNativeSnapStarts() {
    val glide = LiquidGlide(3, 4, 3.6f, .708f, 0f, 550f)
    assertTrue(glide.update(3.6f, false, 10))
    assertNull(glide.snapPage)
    assertTrue(glide.update(3.6f, false, 26))
    assertEquals(.708f, glide.amount, .001f)
    glide.update(3.7f, false, 42)
    glide.update(4f, true, 120)
    assertTrue(glide.amount > .708f)
    assertFalse(glide.update(4f, true, 500))
  }

  @Test fun aStalledReleaseSettlesWithoutAnotherTouchInEitherDirection() {
    for ((from, to) in listOf(3 to 4, 4 to 3)) {
      val release = from + (to - from) * .6f
      val glide = LiquidGlide(from, to, release, .708f, 0f, 550f)
      assertTrue(glide.update(release, false, 0))
      assertTrue(glide.update(release, false, 120))
      assertEquals(to, glide.snapPage)
      assertFalse(glide.update(release, false, 500))
      assertEquals(1f, glide.amount, .001f)
    }
  }

  @Test fun aSlowNativeReturnKeepsItsDestination() {
    val glide = LiquidGlide(0, 1, .7f, .826f, 0f, 550f)
    glide.update(.7f, false, 0)
    glide.update(.69f, false, 100)
    glide.update(.68f, false, 200)
    assertNull(glide.snapPage)
    glide.update(.68f, false, 321)
    assertEquals(0, glide.snapPage)
  }

  @Test fun aStallAfterTheLensFinishesStillSnapsTheRow() {
    val glide = LiquidGlide(0, 1, .8f, .944f, 0f, 550f)
    glide.update(.81f, false, 0)
    glide.update(.85f, false, 100)
    assertTrue(glide.update(.9f, false, 200))
    assertFalse(glide.update(.9f, false, 340))
    assertEquals(1, glide.snapPage)
  }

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
