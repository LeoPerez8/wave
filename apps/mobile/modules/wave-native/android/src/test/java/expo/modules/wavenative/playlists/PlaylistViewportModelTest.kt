package expo.modules.wavenative.playlists

import androidx.recyclerview.widget.ListUpdateCallback
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PlaylistViewportModelTest {
  /** What a diff dispatches to the adapter: changes with their payloads, moves, inserts, removals. */
  private class Recorded : ListUpdateCallback {
    val calls = mutableListOf<String>()
    override fun onInserted(position: Int, count: Int) { calls += "insert $position $count" }
    override fun onRemoved(position: Int, count: Int) { calls += "remove $position $count" }
    override fun onMoved(fromPosition: Int, toPosition: Int) { calls += "move $fromPosition $toPosition" }
    override fun onChanged(position: Int, count: Int, payload: Any?) {
      calls += "change $position $count ${(payload as? PlaylistRowChange)?.bits}"
    }
  }

  private fun row(id: Long, title: String = "Playlist $id") = PlaylistViewportRow(id, title, "3 songs")

  private fun full(count: Int, revision: Long = 1) = PlaylistViewportUpdate(revision,
    order = LongArray(count) { it.toLong() }, upserts = List(count) { row(it.toLong()) })

  private fun dispatched(applied: PlaylistViewportApplied): List<String> =
    Recorded().also { applied.diff!!.dispatchUpdatesTo(it) }.calls

  @Test fun theWholeDatasetIsHeldInOrderWithEveryRowsPlace() {
    val model = PlaylistViewportModel()
    val applied = model.apply(full(10_000))!!
    assertEquals(10_000, applied.state.rows.size)
    assertEquals(9_999L, applied.state.rows.last().id)
    assertEquals(4_321, applied.state.positionOf(4_321L))
    assertEquals(-1, applied.state.positionOf(10_000L))
  }

  @Test fun aProgressTickChangesOnlyThatRowAndOnlyItsProgress() {
    val model = PlaylistViewportModel()
    model.apply(full(50))
    val applied = model.apply(PlaylistViewportUpdate(2, upserts = listOf(row(7).copy(progress = 40))))!!
    assertEquals(listOf("change 7 1 ${PlaylistRowChange.PROGRESS}"), dispatched(applied))
  }

  @Test fun eachKindOfChangeNamesOnlyTheSubviewsItTouches() {
    val base = row(1).copy(covers = listOf("a"))
    assertEquals(0, PlaylistRowChange.between(base, base.copy()))
    // The playing mark is drawn with the stars and downloads.
    assertEquals(PlaylistRowChange.PLAYING or PlaylistRowChange.MARKS,
      PlaylistRowChange.between(base, base.copy(playing = true)))
    assertEquals(PlaylistRowChange.MARKS, PlaylistRowChange.between(base, base.copy(starred = true)))
    assertEquals(PlaylistRowChange.MARKS, PlaylistRowChange.between(base, base.copy(downloaded = true)))
    assertEquals(PlaylistRowChange.COVER, PlaylistRowChange.between(base, base.copy(covers = listOf("b"))))
    assertEquals(PlaylistRowChange.TEXT, PlaylistRowChange.between(base, base.copy(title = "Renamed")))
    assertEquals(PlaylistRowChange.TARGET,
      PlaylistRowChange.between(base, base.copy(left = PlaylistSwipeAction("queue", "Queue", "Queue"))))
  }

  @Test fun aReorderIsAMoveWithoutRebindingTheRowsBetween() {
    val model = PlaylistViewportModel()
    model.apply(full(5))
    val applied = model.apply(PlaylistViewportUpdate(2, order = longArrayOf(1, 2, 3, 0, 4)))!!
    assertEquals(listOf(1L, 2L, 3L, 0L, 4L), applied.state.rows.map { it.id })
    assertTrue(dispatched(applied).all { it.startsWith("move") })
  }

  @Test fun aFarMoveInALongListIsStillOneMoveButANewSortReplacesTheList() {
    val model = PlaylistViewportModel()
    model.apply(full(10_000))
    val moved = model.apply(PlaylistViewportUpdate(2,
      order = LongArray(10_000) { if (it == 9_999) 0L else (it + 1).toLong() }))!!
    assertFalse(moved.replaced)
    assertEquals(listOf("move 0 9999"), dispatched(moved))
    val sorted = model.apply(PlaylistViewportUpdate(3, order = LongArray(10_000) { (9_999 - it).toLong() }))!!
    assertTrue(sorted.replaced)
    assertNull(sorted.diff)
  }

  @Test fun anOrderNamingARowNeverPublishedOrTwiceIsRefused() {
    val model = PlaylistViewportModel()
    model.apply(full(3))
    assertNull(model.apply(PlaylistViewportUpdate(2, order = longArrayOf(0, 1, 9))))
    assertNull(model.apply(PlaylistViewportUpdate(3, order = longArrayOf(0, 1, 1))))
    assertNull(model.apply(PlaylistViewportUpdate(4, upserts = listOf(row(5).copy(title = " ")))))
    assertEquals(listOf(0L, 1L, 2L), model.current.rows.map { it.id })
  }

  @Test fun anOlderRevisionIsIgnored() {
    val model = PlaylistViewportModel()
    model.apply(full(3, revision = 5))
    assertNull(model.apply(PlaylistViewportUpdate(4, upserts = listOf(row(1, "Old")))))
    assertEquals("Playlist 1", model.current.rows[1].title)
  }

  @Test fun aNarrowedOrderKeepsTheRowsItLeavesOutForItsReturn() {
    val model = PlaylistViewportModel()
    model.apply(full(4))
    val narrowed = model.apply(PlaylistViewportUpdate(2, order = longArrayOf(2)))!!
    assertEquals(listOf(2L), narrowed.state.rows.map { it.id })
    assertFalse(dispatched(narrowed).any { it.startsWith("change") })
    // Rows Find left out come back without being sent again.
    val widened = model.apply(PlaylistViewportUpdate(3, order = longArrayOf(0, 1, 2, 3)))!!
    assertEquals(4, widened.state.rows.size)
  }

  @Test fun selectionNamesOnlyTheRowsWhoseCheckChanged() {
    val model = PlaylistViewportModel()
    model.apply(full(10))
    // Starting is a mode change: every row shown follows it, its first check included.
    val started = model.apply(PlaylistViewportUpdate(2, checked = PlaylistChecks(setOf(3L))))!!
    assertTrue(started.modeChanged)
    val toggled = model.apply(PlaylistViewportUpdate(3, checked = PlaylistChecks(setOf(3L, 5L))))!!
    assertEquals(setOf(5L), toggled.checkChanged)
    assertFalse(toggled.modeChanged)
    val ended = model.apply(PlaylistViewportUpdate(4, checked = PlaylistChecks(null)))!!
    assertTrue(ended.modeChanged)
    assertNull(ended.state.checked)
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

  @Test fun aRowsPlanIsItsListsRowsUnderItsIdentityWithTheMovesItsPlaceAllows() {
    val rows = listOf(expo.modules.wavenative.menu.NativeMenuRow("play", "Play", false))
    val mode = PlaylistViewportMode(scope = "1.2", menuPrefix = "playlist", reorderable = true,
      moveUp = "Move Up", moveDown = "Move Down")
    val model = PlaylistViewportModel()
    model.apply(PlaylistViewportUpdate(1, order = longArrayOf(4, 5),
      upserts = listOf(row(4).copy(menu = rows, menuRevision = 3), row(5).copy(menu = rows, menuRevision = 2)),
      mode = mode))
    val first = model.current.planFor(0)!!
    assertEquals("playlist:4@1.2", first.item)
    assertEquals(3L, first.revision)
    assertEquals(listOf("play", "moveDown"), first.rows.map { it.action })
    assertEquals(listOf("play", "moveUp"), model.current.planFor(1)!!.rows.map { it.action })
    model.apply(PlaylistViewportUpdate(2, mode = mode.copy(finding = true)))
    assertEquals(listOf("play"), model.current.planFor(1)!!.rows.map { it.action })
  }
}
