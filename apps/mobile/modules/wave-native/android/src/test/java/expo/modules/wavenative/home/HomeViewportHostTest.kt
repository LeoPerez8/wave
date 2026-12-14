package expo.modules.wavenative.home

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HomeViewportHostTest {
  @Test fun keepsStableSectionsAndCardsOutOfAnIncrementalChange() {
    val host = HomeViewportHost()
    val first = HomeViewportSnapshot(1, listOf(section("dj", card("artist-1")), section("shows", card("show-1"))))
    assertEquals(listOf("dj", "shows"), host.publish(first)?.sectionIds)
    assertEquals(listOf("show-1"), host.publish(first.copy(revision = 2,
      sections = listOf(first.sections[0], section("shows", card("show-1").copy(detail = "Tonight")))))?.cardIds)
  }

  @Test fun rejectsStaleDuplicateAndUnboundedSnapshotsWithoutChangingCurrentData() {
    val host = HomeViewportHost(maxCards = 1)
    val accepted = HomeViewportSnapshot(3, listOf(section("dj", card("artist-1"))))
    assertTrue(host.publish(accepted) != null)
    assertNull(host.publish(accepted))
    assertNull(host.publish(HomeViewportSnapshot(4, listOf(section("dj", card("a")), section("dj", card("b"))))))
    assertNull(host.publish(HomeViewportSnapshot(4, listOf(section("dj", card("a"), card("b")))))
    assertEquals(3L, host.snapshot()?.revision)
  }

  private fun section(id: String, vararg cards: HomeViewportCard) = HomeViewportSection(id, id, cards.toList())
  private fun card(id: String) = HomeViewportCard(id, id, "", null)
}
