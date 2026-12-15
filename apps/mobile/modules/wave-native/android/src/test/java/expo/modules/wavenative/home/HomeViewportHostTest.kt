package expo.modules.wavenative.home

import expo.modules.wavenative.menu.NativeMenuPlan
import expo.modules.wavenative.menu.NativeMenuRow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class HomeViewportHostTest {
  @Test fun reportsOnlyTheCardsThatChangedAndEveryCardOnARepaint() {
    val host = HomeViewportHost()
    val first = snapshot(1, card("show-1"), card("show-2"))
    assertEquals(setOf("show-1", "show-2"), host.publish(first)?.cardIds)
    val renamed = first.copy(revision = 2, section = first.section.copy(cards = listOf(card("show-1").copy(title = "Renamed"), card("show-2"))))
    assertEquals(setOf("show-1"), host.publish(renamed)?.cardIds)
    val repainted = renamed.copy(revision = 3, colors = colors.copy(accent = 0xFF00FF00.toInt()))
    assertEquals(setOf("show-1", "show-2"), host.publish(repainted)?.cardIds)
  }

  @Test fun rejectsStaleDuplicateUnboundedAndUndrawableSnapshotsWithoutChangingCurrentData() {
    val host = HomeViewportHost(maxCards = 2)
    val accepted = snapshot(3, card("show-a"))
    assertEquals(setOf("show-a"), host.publish(accepted)?.cardIds)
    assertNull(host.publish(accepted))
    assertNull(host.publish(snapshot(4, card("show-a"), card("show-a"))))
    assertNull(host.publish(snapshot(4, card("show-a"), card("show-b"), card("show-c"))))
    // Two cards may not share a menu item: a tap would run against the wrong one.
    assertNull(host.publish(snapshot(4, card("show-a"), card("show-b").copy(menu = plan("show-a")))))
    // A menu the host can't draw, or one without its TalkBack label, is refused, not dropped.
    assertNull(host.publish(snapshot(4, card("show-a").copy(menu = NativeMenuPlan("show-a", 1, "A", emptyList())))))
    assertNull(host.publish(snapshot(4, card("show-a").copy(menuLabel = null))))
    assertNull(host.publish(snapshot(4, card("show-a").copy(ticket = null))))
    assertEquals(3L, host.snapshot()?.revision)
  }

  @Test fun changingWindowsNeverAliasesAnOldCoverAndKeepsTheVisibleTicket() {
    val a = card("show-a").copy(artwork = "file:///a")
    val b = card("show-b").copy(artwork = "file:///b")
    val previous = HomeViewportSection("shows", "show", listOf(a, b), start = 300, total = 1000)
    val next = HomeViewportSection("shows", "show", listOf(b, a), start = 301, total = 1000)
    assertEquals(302, next.anchor(previous, 300))
    assertNull(next.cardAt(300))
    assertEquals(b.artwork, next.cardAt(301)?.artwork)
    assertEquals(a.id, next.cardAt(302)?.id)
    val host = HomeViewportHost()
    host.publish(HomeViewportSnapshot(1, colors, previous))
    assertNull(host.publish(HomeViewportSnapshot(2, colors, next.copy(total = 302))))
    assertEquals(emptySet<String>(), host.publish(HomeViewportSnapshot(3, colors, next))?.cardIds)
    val empty = HomeViewportSection("shows", "show", emptyList())
    assertEquals(0, empty.anchor(next, 302))
  }

  @Test fun aSelectingCardOrOneWithoutAPlanHasNoHold() {
    assertEquals(true, card("show-a").holds)
    assertEquals(false, card("show-a").copy(selecting = true).holds)
    assertEquals(false, card("show-a").copy(menu = null).holds)
  }

  private val colors = HomeViewportColors(0xFF000000.toInt(), 0xFF222222.toInt(), -1, 0xFFAAAAAA.toInt(), 0xFFFF9900.toInt())
  private fun snapshot(revision: Long, vararg cards: HomeViewportCard) =
    HomeViewportSnapshot(revision, colors, HomeViewportSection("shows", "show", cards.toList()))
  private fun plan(item: String) = NativeMenuPlan(item, 1, item, listOf(NativeMenuRow("openTickets", "Open Tickets", false)))
  private fun card(id: String) = HomeViewportCard(id, "show", id, "", null, id, "Opens tickets", plan(id), "More actions",
    ticket = HomeViewportTicket("14", "DEC", "Mon", "20:00", "São Paulo", "Venue", 272, 80))
}
