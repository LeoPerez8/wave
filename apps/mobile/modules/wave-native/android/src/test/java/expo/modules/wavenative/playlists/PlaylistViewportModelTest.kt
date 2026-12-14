package expo.modules.wavenative.playlists

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PlaylistViewportModelTest {
  @Test fun progressKeepsTheMenuButChangesToItsTargetOrActionsDoNot() {
    val current = row(1).copy(left = PlaylistSwipeAction("removeFromPlaylist", "Remove", "Remove"))
    assertTrue(current.sameTarget(current.copy(progress = 50, description = "50%", playing = true)))
    assertFalse(current.sameTarget(current.copy(id = 2)))
    assertFalse(current.sameTarget(current.copy(checkable = false)))
    assertFalse(current.sameTarget(current.copy(left = null)))
  }

  @Test fun unavailableRowsOnlyDisableInteractionWhileSelecting() {
    val unavailable = row(1).copy(checkable = false)
    assertFalse(unavailable.enabled(true))
    assertTrue(unavailable.enabled(false))
    assertTrue(row(2).enabled(true))
  }

  @Test fun aSwipeNeedsHorizontalTravelAndAnArmedReleaseWithoutFlickingBack() {
    val swipe = PlaylistSwipe()
    swipe.start()
    assertFalse(swipe.move(12f, 20f, 8))
    assertFalse(swipe.move(180f, 21f, 8))
    swipe.start()
    assertTrue(swipe.move(-20f, 2f, 8))
    assertEquals(null, swipe.release(-99f, 300, 0f))
    swipe.start()
    assertTrue(swipe.move(-120f, 2f, 8))
    assertEquals(null, swipe.release(-120f, 300, 610f))
    swipe.start()
    assertTrue(swipe.move(-120f, 2f, 8))
    assertEquals("left", swipe.release(-120f, 300, 0f))
    assertEquals(null, swipe.release(-120f, 300, 0f))
    swipe.start()
    swipe.cancel()
    assertFalse(swipe.move(110f, 0f, 8))
  }

  @Test fun boundsPublishedRowsAndRejectsDuplicateIdentity() {
    val model = PlaylistViewportModel(maxRows = 2)
    assertTrue(model.publish(listOf(row(1), row(2))))
    assertFalse(model.publish(listOf(row(1), row(1))))
    assertFalse(model.publish(listOf(row(1), row(2), row(3))))
    assertEquals(listOf(1L, 2L), model.rows().map { it.id })
  }

  @Test fun visibleRangeIncludesOnlyBoundedOverscanAndClampsAtEdges() {
    val model = PlaylistViewportModel(overscan = 2)
    assertEquals(0..5, model.range(firstVisible = 0, lastVisible = 3, count = 20))
    assertEquals(8..15, model.range(firstVisible = 10, lastVisible = 13, count = 20))
    assertEquals(0..-1, model.range(firstVisible = 0, lastVisible = -1, count = 20))
  }

  private fun row(id: Long) = PlaylistViewportRow(id, "Playlist $id", "3 songs")
}
