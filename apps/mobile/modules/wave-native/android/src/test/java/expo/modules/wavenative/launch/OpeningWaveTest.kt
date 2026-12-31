package expo.modules.wavenative.launch

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class OpeningWaveTest {
  private val logo = SplashLogo(centreX = 192f, centreY = 416f, dp = 1f)
  private val pill = PillBox(left = 24f, top = 680f, width = 336f, height = 56f)

  private fun at(progress: Float, sweep: Float = 0f) = OpeningWave.lines(progress, logo, pill, sweep)

  @Test
  fun startsOnTheLogoWhereverItsSweepIs() {
    val still = at(0f)
    assertEquals(192f, still.centreX, 0f)
    assertEquals(416f, still.centreY, 0f)
    assertEquals(OpeningWave.LOGO_SCALE, still.half, 0f)
    assertEquals(0.2f * OpeningWave.LOGO_SCALE, still.stroke, 0.001f)
    // A crest of each line, where Core's `logoWaveY` has it.
    assertEquals(416f - 0.43f * OpeningWave.LOGO_SCALE, still.y(top = true, along = -0.6f), 0.01f)
    assertEquals(416f + 0.07f * OpeningWave.LOGO_SCALE, still.y(top = false, along = -0.76f), 0.01f)
    // Half a sweep later the crest is half a wave to the left, so a trough is there.
    assertEquals(416f - 0.07f * OpeningWave.LOGO_SCALE, at(0f, sweep = 0.5f).y(top = true, along = -0.6f), 0.01f)
  }

  @Test
  fun landsAsOneBarThatCoversThePill() {
    for (progress in listOf(OpeningWave.LANDS, 0.9f, 1f)) {
      val bar = at(progress, sweep = 0.3f)
      assertTrue(bar.joined)
      assertEquals(pill.height, bar.stroke, 0f)
      assertEquals(pill.left, bar.centreX - bar.half - bar.stroke / 2, 0.01f)
      assertEquals(pill.left + pill.width, bar.centreX + bar.half + bar.stroke / 2, 0.01f)
      assertEquals(pill.top + pill.height / 2, bar.y(top = true, along = 0.4f), 0.01f)
    }
    assertEquals(1f, OpeningWave.barAlpha(OpeningWave.LANDS), 0f)
    assertEquals(0f, OpeningWave.barAlpha(1f), 0f)
    assertEquals(1f, OpeningWave.tint(OpeningWave.LANDS), 0f)
  }

  @Test
  fun goesDownWithoutTurningBackAndStaysTwoLinesUntilTheyJoin() {
    var last = at(0f)
    for (step in 1..100) {
      val now = at(step / 100f)
      assertTrue(now.centreY >= last.centreY)
      assertTrue(now.gap <= last.gap)
      assertTrue(now.amplitude <= last.amplitude)
      last = now
    }
    assertFalse(at(0.5f).joined)
  }

  @Test
  fun landsOnAPillThatIsNotUnderTheLogo() {
    val aside = PillBox(left = 500f, top = 300f, width = 200f, height = 80f)
    val bar = OpeningWave.lines(1f, logo, aside, 0f)
    assertEquals(600f, bar.centreX, 0f)
    assertEquals(340f, bar.centreY, 0f)
    assertEquals(60f, bar.half, 0f)
  }

  @Test
  fun aPillThatLeavesKeepsItsLastPlace() {
    val landing = LandingBox(pill)
    val gone = { PillBox(0f, 0f, 336f, 56f) }
    assertEquals(pill, landing.follow(inSight = false, gone))
    val moved = pill.copy(top = 660f)
    assertEquals(moved, landing.follow(inSight = true) { moved })
    assertEquals(moved, landing.follow(inSight = false, gone))
  }

  /** Never slower than the 400 ms fade: the whole of Home is clear well before it. */
  @Test
  fun theGroundLeavesInTheFirstFortyPercent() {
    assertEquals(1f, OpeningWave.veil(0f), 0f)
    assertEquals(0.5f, OpeningWave.veil(0.2f), 0.001f)
    assertEquals(0f, OpeningWave.veil(OpeningWave.VEIL_ENDS), 0f)
    assertTrue(OpeningWave.DURATION_MS * OpeningWave.VEIL_ENDS < LaunchLogoExit.FADE_MS)
  }

  @Test
  fun picksUpTheSplashsSweep() {
    assertEquals(0.5f, OpeningWave.sweep(750, 1f, stops = false), 0.001f)
    assertEquals(0.5f, OpeningWave.sweep(2_250, 1f, stops = false), 0.001f)
    assertEquals(0.25f, OpeningWave.sweep(750, 2f, stops = false), 0.001f)
    assertEquals(0f, OpeningWave.sweep(-20, 1f, stops = false), 0f)
    assertEquals(0f, OpeningWave.sweep(750, 0f, stops = false), 0f)
    // Android 12 has stopped it on the still logo; later ones play on.
    assertEquals(0f, OpeningWave.sweep(10_750, 1f, stops = true), 0f)
    assertEquals(0.5f, OpeningWave.sweep(750, 1f, stops = true), 0.001f)
    assertTrue(OpeningWave.sweep(10_750, 1f, stops = false) > 0f)
  }
}
