package expo.modules.wavenative.home

/** A bounded, revisioned Home presentation. Product ordering remains owned by Core. */
data class HomeViewportSnapshot(val revision: Long, val sections: List<HomeViewportSection>)
data class HomeViewportSection(val id: String, val title: String, val cards: List<HomeViewportCard>)
data class HomeViewportCard(val id: String, val title: String, val detail: String, val artwork: String?)

data class HomeViewportChange(val sectionIds: List<String>, val cardIds: List<String>)

/** Accepts incremental snapshots and reports only changed stable IDs for view reuse. */
class HomeViewportHost(private val maxSections: Int = 32, private val maxCards: Int = 240) {
  private var current: HomeViewportSnapshot? = null

  @Synchronized fun publish(next: HomeViewportSnapshot): HomeViewportChange? {
    if (next.revision < 0 || next.sections.size > maxSections) return null
    if (next.sections.map { it.id }.toSet().size != next.sections.size) return null
    if (next.sections.any { it.id.isBlank() || it.title.isBlank() || it.cards.size > maxCards }) return null
    if (next.sections.sumOf { it.cards.size } > maxCards) return null
    val allCards = next.sections.flatMap { it.cards }
    if (allCards.map { it.id }.toSet().size != allCards.size) return null
    if (next.sections.any { section -> section.cards.any { it.id.isBlank() || it.title.isBlank() } ||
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
