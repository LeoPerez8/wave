package expo.modules.wavenative.home

import expo.modules.wavenative.menu.NativeMenuPlan
import expo.modules.wavenative.menu.NativeMenuTheme

/** Home's colour tokens as `processColor` resolved them: integers, never parsed while binding. */
data class HomeViewportColors(val background: Int, val fill: Int, val foreground: Int, val secondary: Int, val accent: Int)

/**
 * One native Home shelf, revisioned: Upcoming Shows' carousel or a Magic Queue page. Product
 * ordering and every card's menu are Core's; the shelf only draws them.
 */
data class HomeViewportSnapshot(
  val revision: Long,
  val colors: HomeViewportColors,
  val section: HomeViewportSection,
  val longPressDelayMs: Long = 500L,
  val menuTheme: NativeMenuTheme = NativeMenuTheme.DEFAULT,
)

data class HomeViewportSection(val id: String, val presentation: String, val cards: List<HomeViewportCard>, val columns: Int = 3,
  val start: Int = 0, val total: Int = cards.size) {
  fun cardAt(position: Int) = cards.getOrNull(position - start)

  fun anchor(previous: HomeViewportSection, first: Int): Int {
    val id = previous.cardAt(first)?.id
    val moved = cards.indexOfFirst { it.id == id }
    return if (moved >= 0) start + moved else first.coerceIn(0, (total - 1).coerceAtLeast(0))
  }
}

data class HomeViewportTicket(val day: String, val month: String, val weekday: String, val time: String?, val city: String, val venue: String, val cardWidth: Int, val stubWidth: Int, val more: String? = null)

/**
 * A card. [artworkRevision] keys its cached cover with [artwork]. [pressLabel] names its tap for TalkBack. [menu] is Core's whole long-press plan, published
 * ahead of input so a hold opens the Activity's native menu host without asking JavaScript;
 * [menuLabel] names that hold for TalkBack. No [menu], or [selecting], and the card has no hold.
 */
data class HomeViewportCard(val id: String, val presentation: String, val title: String, val detail: String,
  val artwork: String?, val accessibilityLabel: String, val pressLabel: String, val menu: NativeMenuPlan? = null,
  val menuLabel: String? = null, val selected: Boolean = false, val selecting: Boolean = false, val width: Int = 104,
  val ticket: HomeViewportTicket? = null,
  /** What the cover's image is besides its URI: a new one drops the cached image even at the same URI. */
  val artworkRevision: String? = null) {
  val holds: Boolean get() = menu != null && !selecting
}

data class HomeViewportChange(val section: Boolean, val cardIds: Set<String>)

/** Accepts newer bounded snapshots and reports which stable card IDs changed, for view reuse. */
class HomeViewportHost(private val maxCards: Int = 240) {
  private var current: HomeViewportSnapshot? = null

  @Synchronized fun publish(next: HomeViewportSnapshot): HomeViewportChange? {
    if (next.revision < 0 || !valid(next.section)) return null
    val previous = current
    if (previous != null && next.revision <= previous.revision) return null
    val oldCards = previous?.section?.cards?.associateBy { it.id }.orEmpty()
    val repaint = previous?.colors != next.colors
    val changed = next.section.cards.filter { repaint || oldCards[it.id] != it }.mapTo(HashSet()) { it.id }
    current = next
    return HomeViewportChange(previous?.section != next.section, changed)
  }

  @Synchronized fun snapshot(): HomeViewportSnapshot? = current

  private fun valid(section: HomeViewportSection): Boolean {
    if (section.id.isBlank() || section.id.length > 128 || section.presentation !in PRESENTATIONS || section.columns !in 1..4) return false
    if (section.cards.size > maxCards || section.start < 0 || section.total < section.start || section.cards.size > section.total - section.start) return false
    if (section.cards.map { it.id }.toSet().size != section.cards.size) return false
    val items = section.cards.mapNotNull { it.menu?.item }
    if (items.toSet().size != items.size) return false
    return section.cards.all { card ->
      card.id.isNotBlank() && card.id.length <= 256 && card.title.isNotBlank() && card.title.length <= 512 &&
        card.detail.length <= 2048 && card.accessibilityLabel.isNotBlank() && card.accessibilityLabel.length <= 2048 &&
        card.pressLabel.isNotBlank() && card.pressLabel.length <= 2048 && (card.artwork?.length ?: 0) <= 2048 &&
        (card.artworkRevision?.length ?: 0) <= 128 &&
        card.presentation == section.presentation &&
        (card.menu == null || (card.menu.valid && card.menu.rows.isNotEmpty() && !card.menuLabel.isNullOrBlank() && card.menuLabel.length <= 2048)) &&
        when (card.presentation) {
          "show" -> card.ticket != null && card.ticket.cardWidth in 1..2000 && card.ticket.stubWidth in 1..500
          else -> card.width in 1..1500
        }
    }
  }

  private companion object {
    val PRESENTATIONS = setOf("show", "song")
  }
}
