package expo.modules.waveglass

import org.junit.Assert.*
import org.junit.Test

class LiquidMixTest {
  private fun mix(length: Double, late: Double = 0.0, beat: Double? = null, period: Double? = null) =
    LiquidMix.of(length, late, beat, period, 390)

  @Test fun withNoBeatItRunsTheStudysPaceHoweverLongTheMix() {
    for (length in listOf(2000.0, 7000.0, 15000.0)) {
      val mix = mix(length)!!
      assertEquals(1500.0, mix.endMs, .001)
      assertEquals(0f, mix.amountAt(0.0), 0f)
      // Gathered at the edge when the crossing begins, 0.55 s before the end.
      assertEquals(.34f, mix.amountAt(950.0), .001f)
      assertEquals(.67f, mix.amountAt(1225.0), .001f)
      assertEquals(1f, mix.amountAt(1500.0), 0f)
      assertEquals(0f, mix.speedAt(1500.0), 0f)
    }
  }

  @Test fun eachBeatPushesTheEdgeInAndItNeverGoesBack() {
    val mix = mix(2000.0)!!
    // Still between the end of one step and the next beat, moving after it.
    assertEquals(mix.amountAt(310.0), mix.amountAt(490.0), .0001f)
    assertTrue(mix.amountAt(700.0) > mix.amountAt(490.0) + .05f)
    assertTrue(mix.speedAt(590.0) > mix.speedAt(490.0) + 1f)
    var last = 0f
    for (ms in 0..1500 step 8) {
      val now = mix.amountAt(ms.toDouble())
      assertTrue("at $ms", now >= last)
      last = now
    }
  }

  @Test fun itEndsOnAMeasuredBeatInsideTheMix() {
    for (period in listOf(300.0, 400.0, 461.5, 600.0, 750.0, 1000.0)) {
      for (beat in listOf(0.0, period * .3, period * .9, -period * .4)) {
        val mix = mix(2000.0, 0.0, beat, period)!!
        val beats = (mix.endMs - beat) / period
        assertEquals("$period from $beat", Math.rint(beats), beats, 1e-6)
        assertTrue(mix.endMs in 550.0..2000.0)
      }
    }
  }

  @Test fun aShortMixFitsItsOwnLength() {
    val mix = mix(1000.0)!!
    assertEquals(750.0, mix.endMs, .001)
    assertEquals(.34f, mix.amountAt(475.0), .001f)
    // One beat of overlap ends where the beat does.
    assertEquals(500.0, mix(500.0, 0.0, 0.0, 500.0)!!.endMs, .001)
    // No beat falls where it can land: the study's pace.
    assertEquals(450.0, mix(600.0, 0.0, 50.0, 900.0)!!.endMs, .001)
  }

  @Test fun drawnLateItStillStartsFromTheEdgeAndLandsOnTheBeat() {
    val mix = mix(2000.0, 180.0, 100.0, 500.0)!!
    assertEquals(0f, mix.amountAt(180.0), 0f)
    assertTrue(mix.amountAt(196.0) < .06f)
    assertEquals(1100.0, mix.endMs, .001)
    for (late in 0..1000 step 50) {
      val end = mix(2000.0, late.toDouble())!!.endMs
      assertTrue("$late", end >= late + 550 && end <= 2000)
    }
  }

  @Test fun aMixTooShortOrMostlyGoneKeepsTheOrdinaryLiquid() {
    assertNull(mix(389.0))
    assertNull(mix(2000.0, 1001.0))
    assertNull(mix(7000.0, 60_000.0))
  }
}
