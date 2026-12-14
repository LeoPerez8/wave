package expo.modules.wavenative.home

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HomeViewportHostTest {
  @Test fun keepsStableSectionsAndCardsOutOfAnIncrementalChange() {
    val host = HomeViewportHost()
    val first = HomeViewportSnapshot(1, colors, listOf(section("dj", card("artist-1")), section("shows", card("show-1"))))
    assertEquals(listOf("dj", "shows"), host.publish(first)?.sectionIds)
    assertEquals(listOf("show-1"), host.publish(first.copy(revision = 2,
      sections = listOf(first.sections[0], section("shows", card("show-1").copy(detail = "Tonight")))))?.cardIds)
  }

  @Test fun rejectsStaleDuplicateAndUnboundedSnapshotsWithoutChangingCurrentData() {
    val host = HomeViewportHost(maxCards = 1)
    val accepted = HomeViewportSnapshot(3, colors, listOf(section("dj", card("artist-1"))))
    assertTrue(host.publish(accepted) != null)
    assertNull(host.publish(accepted))
    assertNull(host.publish(HomeViewportSnapshot(4, colors, listOf(section("dj", card("a")), section("dj", card("b"))))))
    assertNull(host.publish(HomeViewportSnapshot(4, colors, listOf(section("dj", card("a"), card("b"))))))
    assertEquals(3L, host.snapshot()?.revision)
  }

  @Test fun changingWindowsNeverAliasesAnOldCoverOrActionAndKeepsTheVisibleTicket() {
    val a = card("show-a").copy(artwork = "file:///a")
    val b = card("show-b").copy(artwork = "file:///b")
    val previous = section("shows", a, b).copy(start = 300, total = 1000)
    val next = section("shows", b, a).copy(start = 301, total = 1000)
    assertEquals(302, next.anchor(previous, 300))
    assertNull(next.cardAt(300))
    assertEquals(b.artwork, next.cardAt(301)?.artwork)
    assertEquals(a.id, next.cardAt(302)?.id)
    val host = HomeViewportHost()
    host.publish(HomeViewportSnapshot(1, colors, listOf(previous)))
    assertNull(host.publish(HomeViewportSnapshot(2, colors, listOf(next.copy(total = 302)))))
    assertEquals(emptyList<String>(), host.publish(HomeViewportSnapshot(3, colors, listOf(next)))?.cardIds)
    val empty = section("shows")
    assertEquals(0, empty.anchor(next, 302))
    assertNull(empty.cardAt(0))
  }

  private val colors = HomeViewportColors("#000", "#222", "#fff", "#aaa", "#f90")
  private fun section(id: String, vararg cards: HomeViewportCard) = HomeViewportSection(id, id, if (id == "shows") "show" else "dj", cards.toList())
  private fun card(id: String): HomeViewportCard {
    val presentation = if (id.startsWith("show")) "show" else "dj"
    val ticket = if (presentation == "show") HomeViewportTicket("14", "DEC", "Mon", "20:00", "São Paulo", "Venue", 272, 80) else null
    return HomeViewportCard(id, presentation, id, "", null, id, listOf(HomeViewportAction("press", "Open")), ticket = ticket)
  }
}
