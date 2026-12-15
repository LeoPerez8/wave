package expo.modules.wavenative.home

import android.content.Context
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.GridLayout
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import expo.modules.wavenative.menu.NativeMenuCommand
import expo.modules.wavenative.menu.NativeMenuHost
import expo.modules.wavenative.menu.NativeMenuRequest
import expo.modules.wavenative.menu.NativeMenuTiming
import expo.modules.wavenative.menu.NativeMenus

/**
 * One native Home shelf with a height its JavaScript section sets: Upcoming Shows' recycled
 * carousel or a Magic Queue page's grid. It never scrolls vertically and never reports a height.
 * Snapshots arrive decoded and diffed ([publish], on the UI thread, outside any draw pass); a
 * hold opens the card's published plan in the Activity's one native menu host at once.
 */
internal class HomeShelf(
  context: Context,
  private val listener: Listener,
  private val menus: (View) -> NativeMenuHost? = NativeMenus::hostOf,
) : FrameLayout(context), HomeCardOwner {
  interface Listener {
    /** A tap ("press") or an accepted menu row ("menu", with its [command]) on [cardId]. */
    fun action(cardId: String, action: String, revision: Long, command: NativeMenuCommand?)
    /** The carousel's first visible ticket nears its published window's edge. */
    fun window(first: Int)
    /** The menu's open, focus, dismiss and presentation marks, for the perf runner. */
    fun timing(event: Map<String, Any>) = Unit
  }

  override var revision = -1L
    private set
  override var longPressDelayMs = 500L
    private set
  private var snapshot: HomeViewportSnapshot? = null
  private val density = resources.displayMetrics.density
  private val tickets = Tickets()
  private val manager = LinearLayoutManager(context, RecyclerView.HORIZONTAL, false)
  private val carousel = RecyclerView(context).apply {
    layoutManager = manager
    adapter = tickets
    itemAnimator = null
    isNestedScrollingEnabled = false
    clipToPadding = false
    setPadding(dp(24), 0, dp(8), 0)
    addOnScrollListener(object : RecyclerView.OnScrollListener() {
      override fun onScrolled(view: RecyclerView, dx: Int, dy: Int) = tickets.requestWindow()
    })
  }
  private val grid = GridLayout(context).apply { columnCount = 3; useDefaultMargins = false }
  private val songs = HashMap<String, SongCardView>()
  private var menuOrigin: HomeCardView? = null
  private var menuCard: String? = null

  private fun dp(value: Int) = (value * density).toInt()

  /** Applies a newer snapshot; [change] names the cards whose content differs from the last one applied. */
  fun publish(next: HomeViewportSnapshot, change: HomeViewportChange) {
    if (next.revision <= revision) return
    val previous = snapshot
    snapshot = next
    revision = next.revision
    longPressDelayMs = next.longPressDelayMs
    val section = next.section
    val shelf: View = if (section.presentation == "show") carousel else grid
    if (shelf.parent == null) {
      removeAllViews()
      addView(shelf, LayoutParams(LayoutParams.MATCH_PARENT,
        if (shelf === carousel) LayoutParams.MATCH_PARENT else LayoutParams.WRAP_CONTENT))
    }
    val repaint = previous?.colors != next.colors
    if (shelf === carousel) tickets.submit(previous?.section?.takeIf { it.presentation == "show" }, section, change.cardIds, repaint)
    else layoutSongs(section, change.cardIds, repaint)
    followMenu()
  }

  /** The card [id]'s plan in the snapshot applied now, if it still has one. */
  private fun menuOf(id: String?) = snapshot?.section?.cards?.firstOrNull { it.id == id }?.menu

  /** A menu open from this shelf follows its card's newer plan, and closes once the card has none. */
  private fun followMenu() {
    val origin = menuOrigin ?: return
    val host = menus(origin) ?: return
    val open = host.showing
    val plan = menuOf(menuCard)
    if (open == null) return forgetMenu()
    if (plan == null || plan.item != open.item) {
      host.dismiss(origin)
      forgetMenu()
    } else if (plan.revision > open.revision) host.update(plan)
  }

  private fun forgetMenu() {
    menuOrigin = null
    menuCard = null
  }

  private fun closeMenuFrom(card: HomeCardView) {
    if (menuOrigin !== card) return
    menus(card)?.dismiss(card)
    forgetMenu()
  }

  override fun press(card: HomeCardView) {
    val id = card.card?.id ?: return
    if (snapshot?.section?.cards?.any { it.id == id } != true) return
    listener.action(id, "press", revision, null)
  }

  override fun hold(card: HomeCardView) {
    val shown = card.card ?: return
    val plan = shown.menu?.takeIf { shown.holds } ?: return
    if (!card.isShown || !card.isAttachedToWindow) return
    val host = menus(card) ?: return
    val id = shown.id
    val input = System.nanoTime() / 1e6
    val opened = host.show(NativeMenuRequest(
      origin = card,
      plan = plan,
      theme = snapshot?.menuTheme ?: return,
      current = { menuOf(id) },
      onAction = { command -> listener.action(id, "menu", revision, command) },
      onTiming = { event ->
        listener.timing(when (event) {
          is NativeMenuTiming.Phase -> mapOf("phase" to event.name, "gesture" to event.gesture.toDouble(), "atMs" to event.atMs)
          is NativeMenuTiming.Presented -> mutableMapOf<String, Any>("inputMs" to input, "readyMs" to event.readyMs,
            "gesture" to event.gesture.toDouble()).apply { event.drawMs?.let { put("drawMs", it) } }
        })
      },
      onDismiss = { if (menuOrigin === card) forgetMenu() },
    ))
    if (opened) {
      menuOrigin = card
      menuCard = id
    }
  }

  override fun onDetachedFromWindow() {
    menuOrigin?.let(::closeMenuFrom)
    super.onDetachedFromWindow()
  }

  private fun layoutSongs(section: HomeViewportSection, changed: Set<String>, repaint: Boolean) {
    val colors = snapshot?.colors ?: return
    if (grid.columnCount != section.columns) {
      grid.removeAllViews()
      grid.columnCount = section.columns
    }
    val shown = section.cards.mapTo(HashSet()) { it.id }
    songs.keys.filter { it !in shown }.forEach { id -> songs.remove(id)?.let { card -> closeMenuFrom(card); card.unbind(); grid.removeView(card) } }
    val lastRow = section.cards.lastIndex / section.columns
    section.cards.forEachIndexed { index, item ->
      val card = songs[item.id] ?: SongCardView(context, this).also { songs[item.id] = it }
      if (card.card == null || repaint || item.id in changed) card.bind(item, colors)
      val params = (card.layoutParams as? GridLayout.LayoutParams)
        ?: GridLayout.LayoutParams(GridLayout.spec(GridLayout.UNDEFINED), GridLayout.spec(GridLayout.UNDEFINED))
      params.width = dp(item.width)
      params.height = ViewGroup.LayoutParams.WRAP_CONTENT
      params.setMargins(0, 0, if ((index + 1) % section.columns == 0) 0 else dp(8), if (index / section.columns == lastRow) 0 else dp(8))
      if (grid.indexOfChild(card) != index) {
        grid.removeView(card)
        grid.addView(card, index, params)
      } else card.layoutParams = params
    }
    while (grid.childCount > section.cards.size) grid.removeViewAt(grid.childCount - 1)
  }

  private class TicketHolder(val ticket: TicketCardView) : RecyclerView.ViewHolder(ticket)

  /**
   * The carousel's adapter over [HomeViewportSection.total] tickets, of which JavaScript publishes a
   * window. An update rebinds only positions whose card changed, in place (no item animator), so a
   * ticket on screen is never blanked while the next window arrives.
   */
  private inner class Tickets : RecyclerView.Adapter<TicketHolder>() {
    private var data: HomeViewportSection? = null
    private var requested = -1

    override fun getItemCount() = data?.total ?: 0

    fun requestWindow() {
      val current = data ?: return
      val first = manager.findFirstVisibleItemPosition()
      val last = manager.findLastVisibleItemPosition()
      if (first < 0 || first == requested) return
      val end = current.start + current.cards.size
      val buffer = maxOf(2, current.cards.size / 5)
      if ((current.start == 0 || first >= current.start + buffer) && (end == current.total || last < end - buffer)) return
      requested = first
      listener.window(first)
    }

    fun submit(old: HomeViewportSection?, next: HomeViewportSection, changed: Set<String>, repaint: Boolean) {
      val first = manager.findFirstVisibleItemPosition()
      val offset = manager.findViewByPosition(first)?.let { manager.getDecoratedLeft(it) - manager.paddingLeft }
      data = next
      requested = -1
      val previousCount = old?.total ?: 0
      if (next.total > previousCount) notifyItemRangeInserted(previousCount, next.total - previousCount)
      if (next.total < previousCount) notifyItemRangeRemoved(next.total, previousCount - next.total)
      if (old == null) return
      val common = minOf(previousCount, next.total)
      val resized = old.cards.firstOrNull()?.ticket?.cardWidth != next.cards.firstOrNull()?.ticket?.cardWidth
      if (resized || repaint) notifyItemRangeChanged(0, common)
      else {
        // Only the two published windows are compared, even on a jump across thousands of tickets.
        for (i in old.cards.indices) {
          val at = old.start + i
          val now = next.cardAt(at)
          if (at < common && (now == null || now.id != old.cards[i].id || now.id in changed)) notifyItemChanged(at)
        }
        for (i in next.cards.indices) {
          val at = next.start + i
          if (at < common && old.cardAt(at) == null) notifyItemChanged(at)
        }
      }
      if (offset != null) {
        val anchor = next.anchor(old, first)
        if (anchor != first || resized) manager.scrollToPositionWithOffset(anchor, offset)
      }
      post { requestWindow() }
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int) =
      TicketHolder(TicketCardView(parent.context, this@HomeShelf).apply {
        layoutParams = RecyclerView.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.MATCH_PARENT)
          .apply { marginEnd = dp(16) }
      })

    override fun onBindViewHolder(holder: TicketHolder, position: Int) {
      val section = data ?: return
      val ticket = holder.ticket
      val width = dp(section.cards.firstOrNull()?.ticket?.cardWidth ?: 0)
      val params = ticket.layoutParams
      if (params.width != width) {
        params.width = width
        ticket.layoutParams = params
      }
      val card = section.cardAt(position)
      if (card == null) {
        // Past the published window: kept in place, with nothing to tap, until it arrives.
        closeMenuFrom(ticket)
        ticket.unbind()
        ticket.visibility = View.INVISIBLE
        return
      }
      if (ticket.card?.id != card.id) closeMenuFrom(ticket)
      ticket.visibility = View.VISIBLE
      ticket.bind(card, snapshot?.colors ?: return)
    }

    override fun onViewRecycled(holder: TicketHolder) {
      closeMenuFrom(holder.ticket)
      holder.ticket.unbind()
    }
  }
}
