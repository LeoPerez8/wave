package expo.modules.wavenative.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class CrossfadeHandoffTest {
  @Test
  fun theMoveAnOverlapStartedIsReportedAsACrossfadeOnce() {
    val handoff = CrossfadeHandoff()
    handoff.mark("b", nowMs = 10_000)
    assertEquals(1, handoff.take("b", nowMs = 10_020))
    assertNull(handoff.take("b", nowMs = 10_040))
  }

  @Test
  fun anotherMoveHeardFirstLeavesItWaiting() {
    // A sync or playlist move from just before the overlap, still on its way to the module.
    val handoff = CrossfadeHandoff()
    handoff.mark("b", nowMs = 10_000)
    assertNull(handoff.take("a", nowMs = 10_010))
    assertEquals(1, handoff.take("b", nowMs = 10_020))
  }

  @Test
  fun aMoveThatNeverArrivedIsForgottenSoon() {
    // A later move to the same entry (previous, picking it) isn't a crossfade.
    val handoff = CrossfadeHandoff()
    handoff.mark("b", nowMs = 10_000)
    assertNull(handoff.take("c", nowMs = 10_050))
    assertNull(handoff.take("b", nowMs = 40_000))
  }

  @Test
  fun clearingForgetsIt() {
    val handoff = CrossfadeHandoff()
    handoff.mark("b", nowMs = 10_000)
    handoff.clear()
    assertNull(handoff.take("b", nowMs = 10_010))
  }

  @Test
  fun eachOverlapHasItsOwnNumberEvenBetweenTheSameEntries() {
    // The end of the first can reach JS once its song plays again: the number tells them apart.
    val handoff = CrossfadeHandoff()
    handoff.mark("b", nowMs = 10_000)
    assertEquals(1, handoff.fade)
    handoff.clear()
    handoff.mark("b", nowMs = 20_000)
    assertEquals(2, handoff.fade)
    assertEquals(2, handoff.take("b", nowMs = 20_010))
  }
}
