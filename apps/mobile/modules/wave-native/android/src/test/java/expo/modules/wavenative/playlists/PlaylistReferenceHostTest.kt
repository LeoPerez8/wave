package expo.modules.wavenative.playlists

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PlaylistReferenceHostTest {
  @Test fun acceptsOnlyIncreasingRevisionsAndBoundedRows() {
    val host = PlaylistReferenceHost(maxRows = 2)
    assertTrue(host.publish(PlaylistReferenceSnapshot(1, "account-a", listOf(row(1), row(2)))))
    assertFalse(host.publish(PlaylistReferenceSnapshot(1, "account-a", listOf(row(3)))))
    assertFalse(host.publish(PlaylistReferenceSnapshot(2, "account-a", listOf(row(1), row(2), row(3)))))
    assertEquals(listOf(1L, 2L), host.snapshot()?.rows?.map { it.id })
  }

  @Test fun invalidationRemovesCapabilitiesAndAccountChangesAtomically() {
    val host = PlaylistReferenceHost()
    host.publish(PlaylistReferenceSnapshot(1, "account-a", listOf(row(7))))
    assertTrue(host.invalidate(7, "rename"))
    assertNull(host.intent(1, 7, "rename", "a1"))
    assertTrue(host.publish(PlaylistReferenceSnapshot(2, "account-b", listOf(row(8)))))
    assertEquals("account-b", host.snapshot()?.accountId)
    assertNull(host.intent(1, 7, "open", "old-menu"))
  }

  @Test fun acceptsCapabilityOnceAndRejectsDuplicatesAndStaleRevision() {
    val host = PlaylistReferenceHost()
    host.publish(PlaylistReferenceSnapshot(4, "account-a", listOf(row(7))))
    val first = host.intent(4, 7, "open", "menu-1-open")
    assertEquals(4L, first?.revision)
    assertTrue(first?.id?.isNotBlank() == true)
    assertNull(host.intent(4, 7, "open", "menu-1-open"))
    host.publish(PlaylistReferenceSnapshot(5, "account-a", listOf(row(7))))
    assertNull(host.intent(4, 7, "rename", "stale-reply"))
    assertEquals(5L, host.intent(5, 7, "rename", "menu-2-rename")?.revision)
  }

  @Test fun delayedPublicationCannotRestoreThePreviousAccount() {
    val host = PlaylistReferenceHost()
    host.publish(PlaylistReferenceSnapshot(4, "account-a", listOf(row(7))))
    host.publish(PlaylistReferenceSnapshot(6, "account-b", listOf(row(7))))
    assertFalse(host.publish(PlaylistReferenceSnapshot(5, "account-a", listOf(row(7)))))
    assertEquals("account-b", host.snapshot()?.accountId)
    assertNull(host.intent(4, 7, "open", "old-menu"))
  }

  @Test fun oneGestureCannotBothOpenAndSelectOrSurviveARebind() {
    val hold = PlaylistHold()
    hold.start(1, 100, 110)
    assertNull(hold.expire(1, 209))
    assertEquals(210L, hold.expire(1, 245))
    assertFalse(hold.release(1))
    hold.start(1, 300, 110)
    assertTrue(hold.release(1))
    assertNull(hold.expire(1, 500))
    hold.start(1, 600, 110)
    assertNull(hold.expire(2, 800))
    assertFalse(hold.release(2))
    hold.start(2, 900, 110)
    hold.cancel()
    assertFalse(hold.release(2))
    assertNull(hold.expire(2, 1050))
  }

  @Test fun removingARowRevokesItsMenuEvenIfThePublisherReusesTheSameCollections() {
    val host = PlaylistReferenceHost()
    val actions = mutableSetOf("open", "rename")
    val rows = mutableListOf(PlaylistReferenceRow(7, "A", actions))
    assertTrue(host.publish(PlaylistReferenceSnapshot(1, "a", rows)))
    actions.add("delete")
    assertNull(host.intent(1, 7, "delete", "unexpected"))
    rows.clear()
    assertTrue(host.publish(PlaylistReferenceSnapshot(2, "a", rows)))
    assertNull(host.intent(1, 7, "rename", "old"))
    assertFalse(host.publish(PlaylistReferenceSnapshot(1, "a", listOf(row(7)))))
    assertTrue(host.publish(PlaylistReferenceSnapshot(3, "a", listOf(row(7)))))
    assertNull(host.intent(1, 7, "rename", "old"))
    assertEquals("rename", host.intent(3, 7, "rename", "fresh")?.action)
  }

  private fun row(id: Long) = PlaylistReferenceRow(id, "Playlist $id", setOf("open", "queue", "rename"))
}
