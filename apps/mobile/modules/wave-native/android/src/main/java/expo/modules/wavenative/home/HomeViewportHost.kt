package expo.modules.wavenative.home

/** A bounded, revisioned Home presentation. Product ordering remains owned by Core. */
data class HomeViewportColors(val background: String, val fill: String, val foreground: String, val secondary: String, val accent: String)
data class HomeViewportSnapshot(val revision: Long, val colors: HomeViewportColors, val sections: List<HomeViewportSection>)
data class HomeViewportAction(val id: String, val label: String, val busy: Boolean = false)
data class HomeViewportSection(val id: String, val title: String, val presentation: String, val cards: List<HomeViewportCard>, val columns: Int = 3, val action: HomeViewportAction? = null,
  val start: Int = 0, val total: Int = cards.size) {
  fun cardAt(position: Int) = cards.getOrNull(position - start)

  fun anchor(previous: HomeViewportSection, first: Int): Int {
    val id = previous.cardAt(first)?.id
    val moved = cards.indexOfFirst { it.id == id }
    return if (moved >= 0) start + moved else first.coerceIn(0, (total - 1).coerceAtLeast(0))
  }
}
data class HomeViewportTicket(val day: String, val month: String, val weekday: String, val time: String?, val city: String, val venue: String, val cardWidth: Int, val stubWidth: Int)
data class HomeViewportCard(val id: String, val presentation: String, val title: String, val detail: String,
  val artwork: String?, val accessibilityLabel: String, val actions: List<HomeViewportAction>, val selected: Boolean = false,
  val hint: String? = null, val ticket: HomeViewportTicket? = null, val width: Int = 104, val selecting: Boolean = false)

data class HomeViewportChange(val sectionIds: List<String>, val cardIds: List<String>)

/** Accepts incremental snapshots and reports only changed stable IDs for view reuse. */
class HomeViewportHost(private val maxSections: Int = 32, private val maxCards: Int = 240) {
  private var current: HomeViewportSnapshot? = null

  @Synchronized fun publish(next: HomeViewportSnapshot): HomeViewportChange? {
    if (next.revision < 0 || next.sections.size > maxSections) return null
    if (listOf(next.colors.background, next.colors.fill, next.colors.foreground, next.colors.secondary, next.colors.accent).any { it.length > 64 || it.isBlank() }) return null
    if (next.sections.map { it.id }.toSet().size != next.sections.size) return null
    if (next.sections.any { it.id.isBlank() || it.id.length > 128 || (it.title.isBlank() && it.presentation != "dj") || it.title.length > 2048 || it.cards.size > maxCards ||
        it.presentation !in setOf("dj", "show", "song") || it.columns !in 1..4 || it.start < 0 || it.total < it.start || it.cards.size > it.total - it.start ||
        (it.action != null && (it.action.id.isBlank() || it.action.id.length > 128 || it.action.label.isBlank() || it.action.label.length > 2048)) }) return null
    if (next.sections.sumOf { it.cards.size } > maxCards) return null
    val allCards = next.sections.flatMap { it.cards }
    if (allCards.map { it.id }.toSet().size != allCards.size) return null
    if (next.sections.any { section -> section.cards.any { it.id.isBlank() || it.id.length > 256 || it.title.isBlank() || it.title.length > 512 ||
        it.detail.length > 2048 || (it.hint?.length ?: 0) > 2048 || it.accessibilityLabel.isBlank() || it.accessibilityLabel.length > 2048 || (it.artwork?.length ?: 0) > 2048 ||
        it.presentation != section.presentation ||
        (it.presentation == "show" && (it.ticket == null || it.ticket.cardWidth !in 1..2000 || it.ticket.stubWidth !in 1..500)) ||
            (it.presentation == "song" && (it.width <= 0 || it.width > 1500)) ||
        it.actions.isEmpty() || it.actions.any { action -> action.id.isBlank() || action.id.length > 128 || action.label.isBlank() || action.label.length > 2048 } ||
        it.actions.map { action -> action.id }.toSet().size != it.actions.size } ||
        section.cards.map { it.id }.toSet().size != section.cards.size }) return null
    val previous = current
    if (previous != null && next.revision <= previous.revision) return null
    val oldSections = previous?.sections?.associateBy { it.id }.orEmpty()
    val sectionChanges = next.sections.filter { oldSections[it.id] != it }.map { it.id }
    val oldCards = previous?.sections?.flatMap { it.cards }?.associateBy { it.id }.orEmpty()
    val cardChanges = next.sections.flatMap { it.cards }.filter { oldCards[it.id] != it }.map { it.id }
    current = next
    return HomeViewportChange(sectionChanges, cardChanges)
  }

  @Synchronized fun snapshot(): HomeViewportSnapshot? = current
}
