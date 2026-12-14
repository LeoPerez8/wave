package expo.modules.wavenative.playlists

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PlaylistViewportModelTest {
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
