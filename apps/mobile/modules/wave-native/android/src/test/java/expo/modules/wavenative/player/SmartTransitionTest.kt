package expo.modules.wavenative.player

import expo.modules.wavenative.normalize.BeatEdge
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Same worked examples as Core's smartCrossfade.test.ts. */
class SmartTransitionTest {
  private val tail = BeatEdge(9600.0, 9000.0, 400.0, .89)
  private val head = BeatEdge(2400.0, 2450.0, 410.0, .82)

  @Test fun beatAlignmentAndRampsAtEveryOffset() {
    val attacks = listOf(8200L, 8600L, 9000L, 9400L, 9800L, 10200L, 10600L)
    val fades = listOf(1250L, 850L, 450L, 50L, 0L, 0L, 0L)
    val gaps = listOf(0L, 0L, 0L, 0L, 350L, 750L, 1150L)
    for ((i, target) in attacks.withIndex()) {
      val plan = smartTransition(null, null, 10000, i - 3, tail, head)
      assertTrue(plan.rule.startsWith("beat join"))
      assertEquals(target - 2050, plan.startAtMs)
      assertEquals(400L, plan.startFromMs)
      assertEquals(target - 50, plan.audibleAtMs)
      assertEquals(9400L, plan.endMs)
      assertEquals(fades[i], plan.fadeInMs)
      assertEquals(fades[i], plan.fadeOutMs)
      assertEquals(gaps[i], plan.pauseMs)
    }
    val short = smartTransition(null, null, 10000, 0, tail, BeatEdge(100.0, 110.0, 410.0, .82))
    assertEquals(9390L, short.startAtMs)
    assertEquals(100L, short.startFromMs)
    assertTrue(smartTransition(DiscTrack(1,1,1), DiscTrack(1,1,2), 10000,-3,tail,head).sameDisc)
  }

  @Test fun tempoBoundaryAndFallbackUseTrimmedEdges() {
    for (period in listOf(400.0, 800.0, 460.0, 920.0)) {
      assertTrue(smartTransition(null,null,10000,0,tail,head.copy(periodMs=period)).rule.startsWith("beat join"))
    }
    assertTrue(smartTransition(null,null,10000,0,tail.copy(periodMs=800.0),head.copy(periodMs=400.0)).rule.startsWith("beat join"))
    for ((edge, reason) in listOf(null to "analysis not ready", head.copy(beatMs=null) to "no clear beat",
      head.copy(confidence=.7) to "no clear beat", head.copy(periodMs=461.0) to "tempos too far apart",
      head.copy(periodMs=610.0) to "tempos too far apart", head.copy(periodMs=921.0) to "tempos too far apart")) {
      val plan = smartTransition(null,null,10000,-2,tail,edge)
      assertEquals("plain: $reason (4 s overlap, -2)", plan.rule)
      assertEquals(5600L, plan.audibleAtMs)
      assertEquals(9600L, plan.endMs)
      assertEquals(4000L, plan.fadeOutMs)
      assertEquals(if (edge == null) 0L else 2400L, plan.startFromMs)
    }
  }
}
