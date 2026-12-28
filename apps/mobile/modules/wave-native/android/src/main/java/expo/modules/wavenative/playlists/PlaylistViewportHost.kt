package expo.modules.wavenative.playlists

import android.animation.ObjectAnimator
import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Picture
import android.graphics.Rect
import android.graphics.drawable.PictureDrawable
import android.os.Build
import android.os.SystemClock
import android.text.TextUtils
import android.view.DragEvent
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.VelocityTracker
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Button
import android.widget.CheckBox
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.GridLayoutManager
import androidx.recyclerview.widget.ListUpdateCallback
import androidx.recyclerview.widget.RecyclerView
import expo.modules.wavenative.NativeGestures
import expo.modules.wavenative.artwork.ArtworkUris
import expo.modules.wavenative.menu.NativeMenuRequest
import expo.modules.wavenative.menu.NativeMenuTiming
import expo.modules.wavenative.menu.NativeMenus
import kotlin.math.abs

/** What the list tells its publisher (JS), on the UI thread, never once per scrolled frame. */
interface PlaylistViewportEvents {
  /** A tap, swipe, drop, menu row or fallback hold, for the publisher to check and run. */
  fun command(event: Map<String, Any>)
  fun timing(event: Map<String, Any>)
  /** Where the list rests, after a scroll ends: the publisher keeps it for the list's return. */
  fun anchor(anchor: PlaylistAnchor)
  /** The scroll offset in pixels: when a scroll ends, or crosses one of the mode's marks. */
  fun offset(pixels: Int)
  /** The scroll's state each time it changes: "dragging" (a finger), "settling" or "idle". */
  fun scrollState(state: String)
  /** Rows [first]..[last] (row positions) show or are touched without their menu plans. */
  fun needMenus(first: Int, last: Int)
  /** Row [id]'s menu opened, for the publisher to read ahead what its entries show. */
  fun menuOpened(id: Long)
}

/** Draws a row's cover. The app's binds Fresco; each call is a request, so the host makes few. */
interface PlaylistCovers {
  fun create(context: Context): View
  /** Shows [uri] at [size] pixels square ([uri] null clears it, as a recycled row's). */
  fun bind(view: View, uri: String?, size: Int)
}

/**
 * The native Playlists list and playlist (#2252): one vertical [RecyclerView] holding the whole
 * dataset ([PlaylistViewportModel]) with the head (Find, the playlist's header), the rows and the
 * foot (Recommendations) as its view types, so nothing scrolls inside anything. Deltas arrive
 * diffed off the UI thread and are dispatched with [PlaylistRowChange] payloads: a progress tick,
 * a star or a check binds only what it changed, never the cover or the gestures. A row's hold
 * opens the Activity's one native menu ([NativeMenus]) with the plan the list published.
 */
class PlaylistViewportHost(
  context: Context,
  private val covers: PlaylistCovers,
  private val events: PlaylistViewportEvents,
) : FrameLayout(context) {
  val list: RecyclerView = LeavingList(context)
  private val manager = GridLayoutManager(context, 1)
  private val density = resources.displayMetrics.density
  private val adapter = Rows()
  var state: PlaylistViewportState = PlaylistViewportState.EMPTY
    private set
  private var header: View? = null
  private var footer: View? = null
  private var modeVersion = 0
  private var placed = false
  private var restore: PlaylistAnchor? = null
  private var beforeFind: PlaylistAnchor? = null
  private var markIndex = -1
  private var menuRow = -1L
  private var menuOrigin: View? = null
  private var needed: IntRange? = null

  /** The adapter's bindings, by what they bound: tests check that a tick binds only its change. */
  var binds: ((id: Long, bits: Int) -> Unit)? = null

  private val rowStart get() = if (header != null) 1 else 0

  init {
    manager.spanSizeLookup = object : GridLayoutManager.SpanSizeLookup() {
      override fun getSpanSize(position: Int) = if (adapter.getItemViewType(position) == ROW) 1 else manager.spanCount
    }
    list.layoutManager = manager
    list.adapter = adapter
    // Only Find moves surviving songs. Generic item animations also run on sorts and edits.
    list.itemAnimator = null
    list.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> settleFindRows() }
    list.isNestedScrollingEnabled = false
    list.setOnDragListener { _, event -> routeDrag(event) }
    list.addOnScrollListener(object : RecyclerView.OnScrollListener() {
      override fun onScrollStateChanged(recyclerView: RecyclerView, newState: Int) {
        if (newState == RecyclerView.SCROLL_STATE_IDLE) settled() else clearFindRows()
        events.scrollState(
          when (newState) {
            RecyclerView.SCROLL_STATE_DRAGGING -> "dragging"
            RecyclerView.SCROLL_STATE_SETTLING -> "settling"
            else -> "idle"
          },
        )
      }

      override fun onScrolled(recyclerView: RecyclerView, dx: Int, dy: Int) = crossMarks()
    })
    addView(list, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
  }

  private fun dp(value: Int) = (value * density).toInt()

  /**
   * The list, held still while the screen it sits in leaves. react-native-screens marks every
   * view of a leaving screen as transitioning (`startViewTransition`, recursively) so the exit
   * animation keeps drawing what React unmounts. A transitioning child keeps its parent when it
   * is detached, so the first layout under the animation (React removing the head or foot)
   * handed attached rows to the pool, and RecyclerView threw "Scrapped or attached views may not
   * be recycled". The rows are the list's own, never React's: it marks none of them and stops
   * laying out instead, which keeps the rows on screen until the transition ends or is cancelled.
   */
  private class LeavingList(context: Context) : RecyclerView(context) {
    private var leaving = false

    override fun startViewTransition(view: View) {
      if (view.parent !== this || leaving) return
      leaving = true
      suppressLayout(true)
    }

    override fun endViewTransition(view: View) {
      super.endViewTransition(view)
      if (!leaving) return
      leaving = false
      suppressLayout(false)
      requestLayout()
    }
  }

  // Slots: the React head and foot, laid out by React, carried by one cell each.

  /** Sets the head ([index] 0) or foot (1): React's views, which the list carries as cells. */
  fun setSlot(index: Int, view: View?) {
    val had = if (index == 0) header else footer
    if (had === view) return
    (had?.parent as? ViewGroup)?.removeView(had)
    if (index == 0) {
      header = view
      when {
        had == null && view != null -> adapter.notifyItemInserted(0)
        had != null && view == null -> adapter.notifyItemRemoved(0)
        else -> adapter.notifyItemChanged(0)
      }
    } else {
      footer = view
      val at = rowStart + state.rows.size
      when {
        had == null && view != null -> adapter.notifyItemInserted(at)
        had != null && view == null -> adapter.notifyItemRemoved(at)
        else -> adapter.notifyItemChanged(at)
      }
    }
  }

  fun slot(index: Int): View? = if (index == 0) header else footer

  /** A slot's cell: as tall as React laid its view out, which it leaves where React put it. */
  private class SlotCell(context: Context) : ViewGroup(context) {
    private val follow = OnLayoutChangeListener { _, _, top, _, bottom, _, oldTop, _, oldBottom ->
      if (bottom - top != oldBottom - oldTop) post { requestLayout() }
    }
    var content: View? = null
      set(value) {
        if (field === value) return
        field?.removeOnLayoutChangeListener(follow)
        if (field?.parent === this) removeView(field)
        field = value
        if (value != null) {
          (value.parent as? ViewGroup)?.removeView(value)
          addView(value)
          value.addOnLayoutChangeListener(follow)
        }
        requestLayout()
      }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) =
      setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), content?.height ?: 0)

    override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) = Unit
  }

  // Deltas.

  /**
   * Takes [next] whole (UI thread): the state of the source this list now shows, whatever it
   * showed before (another source's revisions say nothing about this one's).
   */
  fun show(next: PlaylistViewportState) {
    if (next === state) return
    take(next, null, true, emptySet(), null, modeDiffers(state, next))
  }

  /**
   * A delta [PlaylistViewportModel] applied, posted to the UI thread in publishing order. It is
   * diffed from the state it was applied to ([PlaylistViewportApplied.from]): on a list showing
   * that state it is dispatched as diffed; on one showing an older state (it took the source
   * between two deltas) the newer state is taken whole; one no newer than what the list shows
   * is dropped. [cost] is what the publish cost before it reached the UI thread.
   */
  fun apply(applied: PlaylistViewportApplied, cost: PlaylistPublishCost? = null) {
    val old = state
    val based = applied.from === old
    if (!based && applied.state.revision <= old.revision) return
    val started = System.nanoTime()
    if (based) take(applied.state, applied.diff, applied.replaced, applied.checkChanged, applied.restore, applied.modeChanged)
    else take(applied.state, null, true, emptySet(), applied.restore, modeDiffers(old, applied.state))
    if (cost != null) events.timing(mapOf("publish" to applied.state.revision.toDouble(), "gesture" to 0.0,
      "decodeMs" to cost.decodeMs, "diffMs" to cost.diffMs, "applyMs" to (System.nanoTime() - started) / 1e6,
      "rows" to cost.rows.toDouble()))
  }

  private fun modeDiffers(old: PlaylistViewportState, next: PlaylistViewportState) =
    old.mode != next.mode || old.selecting != next.selecting

  private fun take(next: PlaylistViewportState, diff: DiffUtil.DiffResult?, whole: Boolean, checkChanged: Set<Long>,
    anchor: PlaylistAnchor?, modeChanged: Boolean) {
    val old = state
    val filtering = old.mode.menuPrefix == "song" && next.mode.menuPrefix == "song" &&
      (old.mode.finding != next.mode.finding || next.mode.finding && old.mode.query != next.mode.query)
    if (next.mode.finding && !old.mode.finding) beforeFind = anchorNow()
    if (filtering) captureFindRows(next)
    else if (whole) clearFindRows()
    else if (departing.isNotEmpty()) cancelReturningImages(next)
    state = next
    when {
      // Stable IDs let RecyclerView keep the same views even above the diff limit.
      filtering && whole -> adapter.notifyDataSetChanged()
      whole -> {
        // A new list (or one taken whole): every row shown is a new row.
        if (old.rows.isNotEmpty()) adapter.notifyItemRangeRemoved(rowStart, old.rows.size)
        if (state.rows.isNotEmpty()) adapter.notifyItemRangeInserted(rowStart, state.rows.size)
      }
      diff != null -> diff.dispatchUpdatesTo(offsetBy(rowStart))
    }
    for (id in checkChanged) {
      val at = state.positionOf(id)
      if (at >= 0) adapter.notifyItemChanged(rowStart + at, PlaylistRowChange(PlaylistRowChange.CHECK))
    }
    anchor?.let { restore = it }
    if (modeChanged) modeChanged(old)
    // The room under a short list follows its rows.
    if (filling(old) && filling(state)) adapter.notifyItemChanged(adapter.itemCount - 1)
    followMenu()
    place()
  }

  private fun canMoveRows() = hasWindowFocus() && isShown && moving == null &&
    Build.VERSION.SDK_INT >= 26 && ValueAnimator.areAnimatorsEnabled()

  private data class FindPosition(val y: Float, val alpha: Float)
  private var findRows: Map<Long, FindPosition>? = null
  private val departing = mutableMapOf<Long, ImageView>()

  // A drawing has no gesture, menu, accessibility node or reference to a recycled holder.
  private fun fadeOut(id: Long, view: View, from: FindPosition) {
    val picture = Picture()
    view.draw(picture.beginRecording(view.width, view.height))
    picture.endRecording()
    val image = ImageView(context).apply {
      importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
      setImageDrawable(PictureDrawable(picture))
      translationY = from.y
      alpha = from.alpha
    }
    departing[id] = image
    addView(image, LayoutParams(view.width, view.height))
    image.animate().alpha(0f).setDuration(CONTROL_MS).withEndAction {
      departing.remove(id)
      removeView(image)
    }.start()
  }

  private fun clearFindRows() {
    findRows = null
    for (image in departing.values) {
      image.animate().cancel()
      removeView(image)
    }
    departing.clear()
  }

  // Another keystroke can bring back one song while earlier departures keep fading.
  private fun cancelReturningImages(next: PlaylistViewportState, positions: MutableMap<Long, FindPosition>? = null) {
    val images = departing.iterator()
    while (images.hasNext()) {
      val (id, image) = images.next()
      if (next.positionOf(id) < 0) continue
      positions?.put(id, FindPosition(image.y, image.alpha))
      images.remove()
      image.animate().cancel()
      removeView(image)
    }
  }

  private fun captureFindRows(next: PlaylistViewportState) {
    val positions = mutableMapOf<Long, FindPosition>()
    val animate = canMoveRows()
    val pending = findRows
    if (animate) cancelReturningImages(next, positions) else clearFindRows()
    for (i in 0 until list.childCount) {
      val holder = list.getChildViewHolder(list.getChildAt(i)) as? RowHolder ?: continue
      val view = holder.view
      val id = holder.rowId
      if (animate && id !in departing && view.getLocalVisibleRect(Rect())) {
        // RecyclerView may still hold the previous rows if two queries land before layout.
        val from = positions[id] ?: pending?.get(id) ?: FindPosition(view.y, view.alpha)
        positions[id] = from
        if (next.positionOf(id) < 0) fadeOut(id, view, from)
      }
      holder.stopFindMotion()
    }
    // An empty result is also a starting point for returning matches.
    if (animate) findRows = positions
  }

  private fun settleFindRows() {
    val positions = findRows ?: return
    findRows = null
    if (!canMoveRows()) {
      clearFindRows()
      return
    }
    for (i in 0 until list.childCount) {
      val holder = list.getChildViewHolder(list.getChildAt(i)) as? RowHolder ?: continue
      val view = holder.view
      if (!view.getLocalVisibleRect(Rect())) continue
      val from = positions[holder.rowId]
      if (from != null && from.y != view.top.toFloat()) {
        view.translationY = from.y - view.top
        holder.slide = ObjectAnimator.ofFloat(view, View.TRANSLATION_Y, 0f).apply {
          duration = FILTER_MS
          start()
        }
      }
      if (from?.alpha != 1f) {
        view.alpha = from?.alpha ?: 0f
        holder.fade = ObjectAnimator.ofFloat(view, View.ALPHA, 1f).apply {
          duration = CONTROL_MS
          start()
        }
      }
    }
  }

  private class Offset(val by: Int) : ListUpdateCallback {
    lateinit var target: RecyclerView.Adapter<*>
    override fun onInserted(position: Int, count: Int) = target.notifyItemRangeInserted(position + by, count)
    override fun onRemoved(position: Int, count: Int) = target.notifyItemRangeRemoved(position + by, count)
    override fun onMoved(fromPosition: Int, toPosition: Int) = target.notifyItemMoved(fromPosition + by, toPosition + by)
    override fun onChanged(position: Int, count: Int, payload: Any?) = target.notifyItemRangeChanged(position + by, count, payload)
  }

  private fun offsetBy(by: Int): ListUpdateCallback = Offset(by).also { it.target = adapter }

  private fun modeChanged(old: PlaylistViewportState) {
    val mode = state.mode
    modeVersion++
    if (manager.spanCount != (if (mode.grid) 2 else 1)) manager.spanCount = if (mode.grid) 2 else 1
    if (filling(old) != filling(state)) {
      if (filling(state)) adapter.notifyItemInserted(adapter.itemCount - 1) else adapter.notifyItemRemoved(adapter.itemCount)
    }
    if (mode.finding && !old.mode.finding) {
      top()
    } else if (mode.finding && mode.query != old.mode.query) top()
    else if (!mode.finding && old.mode.finding) {
      beforeFind?.let { restore = it }
      beforeFind = null
    }
    // Rows on screen follow at once; rows cached off screen as they come back (attach).
    for (i in 0 until list.childCount) {
      val holder = list.getChildViewHolder(list.getChildAt(i)) as? RowHolder ?: continue
      bindMode(holder, old.selecting != state.selecting && mode.menuPrefix == "song")
    }
    if (old.selecting != state.selecting) needed = null
  }

  private fun top() {
    list.stopScroll()
    manager.scrollToPositionWithOffset(0, 0)
    markIndex = -1
  }

  /** Puts the list where it was ([restore]) or, the first time, where it opens. */
  private fun place() {
    if (state.rows.isEmpty() || state.mode.finding) return
    val anchor = restore
    if (anchor != null) {
      val at = if (anchor.id < 0) -1 else state.positionOf(anchor.id)
      if (anchor.id < 0) manager.scrollToPositionWithOffset(0, -anchor.offset)
      else if (at >= 0) manager.scrollToPositionWithOffset(rowStart + at, anchor.offset)
      if (anchor.id < 0 || at >= 0) {
        restore = null
        placed = true
        return
      }
    }
    if (!placed) {
      placed = true
      if (state.mode.initialOffset > 0 && header != null) manager.scrollToPositionWithOffset(0, -state.mode.initialOffset)
    }
  }

  /** Where the list is: its first row and that row's top, or the head's offset. */
  fun anchorNow(): PlaylistAnchor? {
    val first = manager.findFirstVisibleItemPosition()
    val child = manager.findViewByPosition(first) ?: return null
    if (first == 0 && header != null) return PlaylistAnchor(-1, -child.top)
    val id = (list.getChildViewHolder(child) as? RowHolder)?.rowId ?: return null
    return PlaylistAnchor(id, child.top)
  }

  private fun settled() {
    if (!state.mode.finding) anchorNow()?.let(events::anchor)
    events.offset(offsetNow())
    // Rows at rest without plans ask for them, ahead of any hold.
    val first = manager.findFirstVisibleItemPosition() - rowStart
    val last = manager.findLastVisibleItemPosition() - rowStart
    if (last < 0 || state.selecting) return
    val range = first.coerceAtLeast(0)..last.coerceAtMost(state.rows.size - 1)
    if (range != needed && range.any { state.rows[it].menu == null }) {
      needed = range
      events.needMenus(range.first, range.last)
    }
  }

  /** The scroll offset in pixels: the head's height, then rows of one line's height. */
  fun offsetNow(): Int {
    val first = manager.findFirstVisibleItemPosition()
    val child = manager.findViewByPosition(first) ?: return 0
    if (first == 0 && header != null) return -child.top
    val line = (first - rowStart).coerceAtLeast(0) / manager.spanCount
    return (header?.height ?: 0) + line * child.height - child.top
  }

  private fun crossMarks() {
    val marks = state.mode.marks
    if (marks.isEmpty()) return
    val offset = offsetNow()
    val index = marks.count { it <= offset }
    if (index != markIndex) {
      markIndex = index
      events.offset(offset)
    }
  }

  /** Scrolls to [offset] pixels from the top (the head's Go Up, Go to Suggestions). */
  fun scrollToOffset(offset: Int, animated: Boolean) {
    if (animated) list.smoothScrollBy(0, offset - offsetNow())
    else {
      list.stopScroll()
      list.scrollBy(0, offset - offsetNow())
    }
  }

  /** Scrolls the foot (Recommendations) into view. */
  fun scrollToFoot(animated: Boolean) {
    if (footer == null) return
    val at = rowStart + state.rows.size
    if (animated) list.smoothScrollToPosition(at) else manager.scrollToPositionWithOffset(at, 0)
  }

  // Menus.

  /** An open menu from a row follows the row's newer plan; a row gone or moved closes it. */
  private fun followMenu() {
    val origin = menuOrigin ?: return
    val menus = NativeMenus.hostOf(this) ?: return
    if (!menus.follow(origin, state.planFor(state.positionOf(menuRow)))) menuOrigin = null
  }

  private fun showMenu(holder: RowHolder, expiry: Long): Boolean {
    val position = holder.bindingAdapterPosition - rowStart
    val row = state.rows.getOrNull(position) ?: return false
    if (row.id != holder.rowId || state.selecting) return false
    val plan = state.planFor(position)
    if (plan == null) {
      // No plan yet (a fling's far row touched at once): the publisher opens its own menu.
      send(holder, "hold", NativeGestures.next())
      return true
    }
    val origin = holder.itemView
    val anchor = Rect()
    if (!origin.isAttachedToWindow || !origin.getLocalVisibleRect(anchor) || anchor.isEmpty) return false
    val key = plan.item
    val shown = NativeMenus.show(NativeMenuRequest(
      origin = origin,
      plan = plan,
      theme = state.mode.theme,
      current = { state.planFor(state.positionOf(row.id)) },
      onAction = { command ->
        sendFor(row.id, command.action, command.gesture, mapOf("item" to command.item, "revision" to command.revision.toDouble()))
      },
      onTiming = { event ->
        when (event) {
          is NativeMenuTiming.Phase -> events.timing(mapOf("phase" to event.name,
            "gesture" to event.gesture.toDouble(), "binding" to key, "atMs" to event.atMs))
          is NativeMenuTiming.Presented -> events.timing(mutableMapOf<String, Any>("inputMs" to expiry.toDouble(),
            "readyMs" to event.readyMs, "gesture" to event.gesture.toDouble(), "binding" to key)
            .apply { event.drawMs?.let { put("drawMs", it) } })
        }
      },
    ))
    if (shown) {
      menuRow = row.id
      menuOrigin = origin
      events.menuOpened(row.id)
    }
    return shown
  }

  private fun send(holder: RowHolder, action: String, gesture: Long, extra: Map<String, Any> = emptyMap()) {
    val position = holder.bindingAdapterPosition - rowStart
    if (state.rows.getOrNull(position)?.id != holder.rowId) return
    sendFor(holder.rowId, action, gesture, extra)
  }

  private fun sendFor(id: Long, action: String, gesture: Long, extra: Map<String, Any> = emptyMap()) {
    if (!isAttachedToWindow || state.positionOf(id) < 0) return
    events.command(mapOf("action" to action, "id" to id.toDouble(), "scope" to state.mode.scope,
      "gesture" to gesture.toDouble(), "atMs" to System.nanoTime() / 1e6) + extra)
  }

  // Reordering by the grip.

  private class Move(val scope: String, val id: Long, val from: Int)
  private var moving: Move? = null
  private var edgeSpeed = 0
  private val scrollAtEdge = object : Runnable {
    override fun run() {
      if (moving == null || edgeSpeed == 0 || !isAttachedToWindow) return
      list.scrollBy(0, edgeSpeed)
      list.postOnAnimation(this)
    }
  }

  private fun stopEdge() {
    list.removeCallbacks(scrollAtEdge)
    edgeSpeed = 0
  }

  private fun routeDrag(event: DragEvent): Boolean {
    val move = moving ?: return false
    if (event.localState !== move) return false
    if (event.action == DragEvent.ACTION_DRAG_ENDED || move.scope != state.mode.scope || !state.movable) {
      stopEdge()
      moving = null
      return false
    }
    when (event.action) {
      DragEvent.ACTION_DRAG_EXITED -> stopEdge()
      DragEvent.ACTION_DRAG_LOCATION -> {
        val edge = dp(48)
        val speed = when {
          event.y < edge -> -edge / 5
          event.y > list.height - edge -> edge / 5
          else -> 0
        }
        if (speed != edgeSpeed) {
          stopEdge()
          edgeSpeed = speed
          if (speed != 0) list.postOnAnimation(scrollAtEdge)
        }
      }
      DragEvent.ACTION_DROP -> {
        stopEdge()
        moving = null
        val child = list.findChildViewUnder(event.x, event.y) ?: return false
        val holder = list.getChildViewHolder(child) as? RowHolder ?: return false
        val to = holder.bindingAdapterPosition - rowStart
        if (to == move.from || to < 0 || state.rows.getOrNull(to)?.id != holder.rowId) return false
        sendFor(move.id, "move", NativeGestures.next(), mapOf("targetId" to holder.rowId.toDouble(),
          "from" to move.from, "to" to to))
      }
    }
    return true
  }

  override fun onDetachedFromWindow() {
    if (!state.mode.finding) anchorNow()?.let(events::anchor)
    moving = null
    stopEdge()
    menuOrigin?.let { NativeMenus.hostOf(this)?.dismiss(it) }
    menuOrigin = null
    clearFindRows()
    super.onDetachedFromWindow()
  }

  // Rows.

  private fun bindMode(holder: RowHolder, animateSelection: Boolean = false) {
    holder.modeVersion = modeVersion
    val position = holder.bindingAdapterPosition - rowStart
    val row = state.rows.getOrNull(position)
    if (row == null || row.id != holder.rowId) return
    bindRow(holder, row, PlaylistRowChange.ALL, animateSelection)
  }

  /** Binds the subviews [bits] name, and the mode's (every bind follows the current mode). */
  private fun bindRow(holder: RowHolder, row: PlaylistViewportRow, requested: Int, animateSelection: Boolean = false) {
    val mode = state.mode
    var bits = requested
    if (holder.rowId != row.id) {
      holder.view.reset()
      holder.rowId = row.id
      bits = PlaylistRowChange.ALL
    }
    val previous = holder.row
    holder.row = row
    binds?.invoke(row.id, bits)
    val grid = mode.grid
    if (bits and PlaylistRowChange.TEXT != 0) {
      holder.title.text = row.title
      holder.detail.text = row.detail
      holder.view.contentDescription = row.description
    }
    if (bits and PlaylistRowChange.COVER != 0 || holder.grid != grid) {
      val size = if (grid) (list.width / 2).coerceAtLeast(1) else dp(40)
      val key = PlaylistCoverKey.of(row.covers, size, context.packageName)
      if (holder.coverKey != key) {
        if (holder.coverKey?.size != size) holder.cover.layoutParams = LinearLayout.LayoutParams(size, size)
        covers.bind(holder.cover, key.uri, size)
        holder.coverKey = key
      }
    }
    if (holder.grid != grid) {
      holder.grid = grid
      holder.body.orientation = if (grid) LinearLayout.VERTICAL else LinearLayout.HORIZONTAL
      holder.title.maxLines = if (grid) 2 else 1
      holder.column.layoutParams = if (grid) LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
        else LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f)
    }
    if (bits and (PlaylistRowChange.MARKS or PlaylistRowChange.PLAYING) != 0) {
      holder.marks.text = buildString {
        append(row.trailing)
        val flags = listOfNotNull(
          if (row.playing) "▶" else null, if (row.starred) "★" else null,
          if (row.downloaded) "↓" else null, if (row.explicit) "🅴" else null,
        )
        if (flags.isNotEmpty()) {
          if (isNotEmpty()) append('\n')
          append(flags.joinToString(" "))
        }
      }
      holder.marks.visibility = if (holder.marks.text.isEmpty()) View.GONE else View.VISIBLE
    }
    if (bits and PlaylistRowChange.PROGRESS != 0) {
      holder.progress.visibility = if (row.progress == null) View.GONE else View.VISIBLE
      holder.progress.progress = row.progress ?: 0
    }
    if (bits and PlaylistRowChange.DIMMED != 0) {
      val alpha = if (row.dimmed) 0.45f else 1f
      holder.recordingFade?.cancel()
      // Only an unavailable recording becoming playable in the same visible cell.
      if (previous != null && previous.id == row.id && !previous.checkable && row.checkable &&
        !row.dimmed && holder.view.hasWindowFocus() && holder.view.getLocalVisibleRect(Rect()) &&
        Build.VERSION.SDK_INT >= 26 && ValueAnimator.areAnimatorsEnabled()) {
        holder.recordingFade = holder.body.animate().alpha(alpha).setDuration(CONTROL_MS)
        holder.recordingFade?.start()
      } else holder.body.alpha = alpha
    }
    if (bits and PlaylistRowChange.TARGET != 0) holder.view.bindTarget(row)
    // The mode's subviews: colours, check, grip, padding. Plain field writes when unchanged.
    holder.title.setTextColor(if (row.playing) mode.highlight else mode.ink)
    holder.detail.setTextColor(mode.secondary)
    holder.marks.setTextColor(mode.secondary)
    holder.grip.setColorFilter(mode.secondary)
    val selecting = state.selecting
    holder.check.isChecked = row.checkable && state.checked?.contains(row.id) == true
    holder.view.isSelected = if (!selecting) row.playing else holder.check.isChecked
    holder.controls(selecting && row.checkable, state.movable, selecting || state.movable, animateSelection)
    holder.view.isEnabled = row.enabled(selecting)
  }


  private inner class RowHolder(val view: RowView) : RecyclerView.ViewHolder(view) {
    lateinit var title: TextView
    lateinit var detail: TextView
    lateinit var column: LinearLayout
    lateinit var body: LinearLayout
    lateinit var cover: View
    lateinit var check: CheckBox
    lateinit var grip: ImageView
    lateinit var marks: TextView
    lateinit var progress: ProgressBar
    lateinit var reveal: TextView
    var recordingFade: android.view.ViewPropertyAnimator? = null
    private var controlsMotion: ValueAnimator? = null
    private var showCheck = false
    private var showGrip = false
    private var targetEndPadding = 0
    private var controlSpace = 0
    var inlineCheck = false
      private set

    fun controls(checkedSlot: Boolean, movable: Boolean, reserveControlSpace: Boolean, animate: Boolean) {
      val padding = if (reserveControlSpace) dp(48) else 0
      val mode = state.mode
      val inline = mode.menuPrefix == "song" && (!mode.reorderable || mode.finding)
      if (controlsMotion != null && checkedSlot == showCheck && movable == showGrip && padding == targetEndPadding &&
        inlineCheck == inline && canMoveRows()) return
      controlsMotion?.cancel()
      controlsMotion = null
      showCheck = checkedSlot
      showGrip = movable
      targetEndPadding = padding
      inlineCheck = inline
      if (!animate || !canMoveRows() || !view.getLocalVisibleRect(Rect())) {
        finishControls()
        return
      }
      val fromCheck = check.alpha
      val fromGrip = grip.alpha
      val fromEnd = controlSpace
      if (showCheck) check.visibility = View.VISIBLE
      if (showGrip) grip.visibility = View.VISIBLE
      controlsMotion = ValueAnimator.ofFloat(0f, 1f).apply {
        duration = CONTROL_MS
        addUpdateListener {
          val progress = it.animatedFraction
          check.alpha = fromCheck + ((if (showCheck) 1f else 0f) - fromCheck) * progress
          grip.alpha = fromGrip + ((if (showGrip) 1f else 0f) - fromGrip) * progress
          setEndPadding(fromEnd + ((targetEndPadding - fromEnd) * progress).toInt())
          if (progress == 1f) {
            controlsMotion = null
            finishControls()
          }
        }
      }
      controlsMotion?.start()
    }

    fun finishControls() {
      controlsMotion?.cancel()
      controlsMotion = null
      check.visibility = if (showCheck) View.VISIBLE else View.GONE
      grip.visibility = if (showGrip) View.VISIBLE else View.GONE
      check.alpha = if (showCheck) 1f else 0f
      grip.alpha = if (showGrip) 1f else 0f
      setEndPadding(targetEndPadding)
    }

    private fun setEndPadding(value: Int) {
      controlSpace = value
      // With no grip to replace, borrow space from the title alone, before the duration.
      val bodyEnd = if (inlineCheck) 0 else value
      if (body.paddingEnd != bodyEnd) body.setPaddingRelative(0, 0, bodyEnd, 0)
      val columnEnd = dp(16) + if (inlineCheck) value else 0
      if (column.paddingEnd != columnEnd) {
        column.setPaddingRelative(dp(16), dp(16), columnEnd, dp(16))
      }
    }

    var slide: ObjectAnimator? = null
    var fade: ObjectAnimator? = null

    fun stopFindMotion() {
      fade?.cancel()
      fade = null
      view.alpha = 1f
      slide?.cancel()
      slide = null
      view.translationY = 0f
    }

    var rowId = -1L
    var row: PlaylistViewportRow? = null
    /** What the cover shows: unchanged, it is never bound again. */
    var coverKey: PlaylistCoverKey? = null
    var grid: Boolean? = null
    var modeVersion = -1
  }

  private class SlotHolder(val cell: SlotCell) : RecyclerView.ViewHolder(cell)

  private class FillHolder(cell: View) : RecyclerView.ViewHolder(cell)

  private fun filling(of: PlaylistViewportState) = of.mode.minHeight > 0

  /**
   * The room under a short list (Find's): as tall as the content above it falls short of the
   * mode's minimum height, so the head can scroll away however few rows Find shows.
   */
  private inner class FillCell(context: Context) : View(context) {
    init { importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
      var line = 0
      for (i in 0 until list.childCount) {
        val child = list.getChildAt(i)
        if (list.getChildViewHolder(child) is RowHolder) { line = child.height; break }
      }
      if (line <= 0) line = dp(72)
      val lines = (state.rows.size + manager.spanCount - 1) / manager.spanCount
      val above = (header?.height ?: 0) + lines * line + (footer?.height ?: 0)
      setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), (state.mode.minHeight - above).coerceAtLeast(0))
    }
  }

  private inner class Rows : RecyclerView.Adapter<RecyclerView.ViewHolder>() {
    init { setHasStableIds(true) }

    override fun getItemId(position: Int): Long {
      val type = getItemViewType(position)
      return if (type == ROW) state.rows[position - rowStart].id else -1L - type
    }

    override fun getItemCount() = rowStart + state.rows.size + (if (footer != null) 1 else 0) + (if (filling(state)) 1 else 0)

    override fun getItemViewType(position: Int): Int {
      val fill = filling(state)
      return when {
        header != null && position == 0 -> HEAD
        fill && position == itemCount - 1 -> FILL
        footer != null && position == itemCount - (if (fill) 2 else 1) -> FOOT
        else -> ROW
      }
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): RecyclerView.ViewHolder {
      if (viewType == FILL) return FillHolder(FillCell(parent.context)).also {
        it.itemView.layoutParams = RecyclerView.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
      }
      if (viewType != ROW) return SlotHolder(SlotCell(parent.context)).also {
        it.cell.layoutParams = RecyclerView.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
        // One cell per slot: React's view is never handed to another one by the pool.
        it.setIsRecyclable(false)
      }
      val holder = RowHolder(RowView(parent.context))
      holder.view.holder = holder
      holder.view.build(holder)
      return holder
    }

    override fun onBindViewHolder(holder: RecyclerView.ViewHolder, position: Int) =
      onBindViewHolder(holder, position, mutableListOf())

    override fun onBindViewHolder(holder: RecyclerView.ViewHolder, position: Int, payloads: MutableList<Any>) {
      if (holder is SlotHolder) {
        holder.cell.content = if (getItemViewType(position) == HEAD) header else footer
        return
      }
      if (holder is FillHolder) {
        holder.itemView.requestLayout()
        return
      }
      holder as RowHolder
      val row = state.rows.getOrNull(position - rowStart) ?: return
      var bits = 0
      for (payload in payloads) bits = bits or ((payload as? PlaylistRowChange)?.bits ?: PlaylistRowChange.ALL)
      if (payloads.isEmpty()) bits = PlaylistRowChange.ALL
      holder.modeVersion = modeVersion
      bindRow(holder, row, bits)
    }

    override fun onViewAttachedToWindow(holder: RecyclerView.ViewHolder) {
      if (holder is RowHolder && holder.modeVersion != modeVersion) bindMode(holder)
    }

    override fun onViewDetachedFromWindow(holder: RecyclerView.ViewHolder) {
      if (holder is RowHolder) {
        holder.stopFindMotion()
        holder.finishControls()
      }
      if (holder is RowHolder && holder.recordingFade != null) {
        holder.recordingFade?.cancel()
        holder.recordingFade = null
        holder.body.alpha = if (holder.row?.dimmed == true) 0.45f else 1f
      }
    }

    override fun onViewRecycled(holder: RecyclerView.ViewHolder) {
      if (holder is SlotHolder) holder.cell.content = null
      if (holder !is RowHolder) return
      covers.bind(holder.cover, null, holder.coverKey?.size ?: -1)
      holder.coverKey = null
      holder.view.reset()
      holder.rowId = -1
      holder.row = null
    }
  }

  /**
   * A row's own view: it owns the whole gesture on the UI thread (tap, hold, swipe), so no
   * per-row React target sits over it. A rebinding of the same row keeps a hold or swipe going.
   */
  private inner class RowView(context: Context) : FrameLayout(context) {
    lateinit var holder: RowHolder
    private val hold = PlaylistHold()
    private val swipe = PlaylistSwipe()
    private var velocity: VelocityTracker? = null
    private var armed = false
    private var version = 0L
    private var x0 = 0f
    private var y0 = 0f
    private var left: PlaylistSwipeAction? = null
    private var right: PlaylistSwipeAction? = null
    private val slop = ViewConfiguration.get(context).scaledTouchSlop
    private val wake = Runnable { expire() }

    init {
      isClickable = true
      isLongClickable = true
      isFocusable = true
      importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
      setOnClickListener { send(holder, "open", NativeGestures.next()) }
      setOnLongClickListener { if (!state.selecting) showMenu(holder, SystemClock.uptimeMillis()) else false }
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
      super.onLayout(changed, left, top, right, bottom)
      val check = holder.check
      if (!holder.inlineCheck || check.visibility != VISIBLE) return
      val column = holder.column
      val space = (column.paddingEnd - dp(16)).coerceIn(0, column.width)
      val start = if (layoutDirection == LAYOUT_DIRECTION_RTL) column.left else column.right - space
      check.layout(start, check.top, start + space, check.bottom)
    }

    fun build(holder: RowHolder) {
      val pad = dp(16)
      val column = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(pad, pad, pad, pad)
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
      }
      val title = TextView(context).apply { textSize = 16f; maxLines = 1; ellipsize = TextUtils.TruncateAt.END }
      val detail = TextView(context).apply { textSize = 12f; maxLines = 1; ellipsize = TextUtils.TruncateAt.END }
      column.addView(title)
      column.addView(detail)
      val cover = covers.create(context).apply { importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO }
      val marks = TextView(context).apply {
        textSize = 12f
        gravity = Gravity.END
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
      }
      val body = LinearLayout(context).apply {
        gravity = Gravity.CENTER_VERTICAL
        addView(cover, LinearLayout.LayoutParams(dp(40), dp(40)))
        addView(column, LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
        addView(marks)
      }
      val reveal = TextView(context).apply {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        setPadding(pad, 0, pad, 0)
        visibility = GONE
      }
      addView(reveal, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
      addView(body, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
      val check = CheckBox(context).apply {
        isClickable = false
        isFocusable = false
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        visibility = GONE
      }
      addView(check, LayoutParams(pad * 3, pad * 3, Gravity.END or Gravity.CENTER_VERTICAL))
      val grip = ImageView(context).apply {
        setImageResource(android.R.drawable.ic_menu_sort_by_size)
        setPadding(pad / 2, pad / 2, pad / 2, pad / 2)
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        visibility = GONE
      }
      addView(grip, LayoutParams(pad * 3, pad * 3, Gravity.END or Gravity.CENTER_VERTICAL))
      val progress = ProgressBar(context, null, android.R.attr.progressBarStyleHorizontal).apply {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        visibility = GONE
      }
      addView(progress, LayoutParams(LayoutParams.MATCH_PARENT, pad / 4, Gravity.BOTTOM))
      holder.title = title
      holder.detail = detail
      holder.column = column
      holder.body = body
      holder.cover = cover
      holder.check = check
      holder.grip = grip
      holder.marks = marks
      holder.progress = progress
      holder.reveal = reveal
      grip.setOnTouchListener { _, event ->
        if (!state.movable) return@setOnTouchListener false
        val from = holder.bindingAdapterPosition - rowStart
        if (event.actionMasked == MotionEvent.ACTION_DOWN && from >= 0 &&
          state.rows.getOrNull(from)?.id == holder.rowId) {
          val move = Move(state.mode.scope, holder.rowId, from)
          moving = move
          if (!startDragAndDrop(null, DragShadowBuilder(this), move, 0)) moving = null
        }
        true
      }
    }

    /** A new row: any gesture of the old one ends. */
    fun reset() {
      holder.stopFindMotion()
      holder.finishControls()
      cancelPendingInputEvents()
      isPressed = false
      clearGesture()
      version++
    }

    fun bindTarget(row: PlaylistViewportRow) {
      left = row.left
      right = row.right
    }

    private fun slide(distance: Float, action: PlaylistSwipeAction?, ready: Boolean) {
      holder.body.translationX = distance
      holder.grip.translationX = distance
      val reveal = holder.reveal
      reveal.visibility = if (action == null) GONE else VISIBLE
      if (action == null) return
      reveal.text = action.label
      reveal.gravity = Gravity.CENTER_VERTICAL or (if (distance < 0) Gravity.RIGHT else Gravity.LEFT)
      reveal.setTextColor(if (action.action == "removeFromPlaylist") state.mode.danger else state.mode.highlight)
      reveal.alpha = if (ready) 1f else 0.65f
      reveal.clipBounds = if (distance < 0) Rect(width + distance.toInt(), 0, width, height)
        else Rect(0, 0, distance.toInt(), height)
    }

    private fun clearGesture() {
      swipe.cancel()
      velocity?.recycle()
      velocity = null
      armed = false
      if (::holder.isInitialized) slide(0f, null, false)
      hold.cancel()
      removeCallbacks(wake)
    }

    override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
      super.onWindowFocusChanged(hasWindowFocus)
      if (!hasWindowFocus) clearGesture()
    }

    override fun onDetachedFromWindow() {
      clearGesture()
      super.onDetachedFromWindow()
    }

    private fun swipes() = !state.selecting && (left != null || right != null)

    override fun onTouchEvent(event: MotionEvent): Boolean {
      if (holder.rowId < 0 || !isEnabled) return false
      if (state.selecting) return super.onTouchEvent(event)
      when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          clearGesture()
          isPressed = true
          if (swipes()) {
            swipe.start()
            velocity = VelocityTracker.obtain().also { it.addMovement(event) }
          }
          x0 = event.x
          y0 = event.y
          val delay = state.mode.delay
          hold.start(version, event.downTime, delay)
          postDelayed(wake, delay)
          val at = holder.bindingAdapterPosition - rowStart
          if (holder.row?.menu == null && at >= 0) events.needMenus(at, at)
        }
        MotionEvent.ACTION_MOVE -> {
          val dx = event.x - x0
          val dy = event.y - y0
          velocity?.addMovement(event)
          if (swipe.move(dx, dy, slop)) {
            hold.cancel()
            removeCallbacks(wake)
            isPressed = false
            parent.requestDisallowInterceptTouchEvent(true)
            val action = if (dx < 0) left else right
            val ready = action != null && swipe.armed(dx, width) != null
            if (ready && !armed) performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
            armed = ready
            slide(if (action == null) 0f else dx, action, ready)
          } else if (abs(dx) > slop || abs(dy) > slop) {
            isPressed = false
            clearGesture()
          }
        }
        MotionEvent.ACTION_CANCEL, MotionEvent.ACTION_POINTER_DOWN -> {
          isPressed = false
          clearGesture()
        }
        MotionEvent.ACTION_UP -> {
          isPressed = false
          removeCallbacks(wake)
          val speed = velocity?.run {
            addMovement(event)
            computeCurrentVelocity(1000)
            xVelocity / density
          } ?: 0f
          val side = swipe.release(event.x - x0, width, speed)
          val action = when (side) {
            "left" -> left
            "right" -> right
            else -> null
          }
          expire(event.eventTime)
          val tap = hold.release(version)
          clearGesture()
          if (action != null) send(holder, "$side:" + action.action, NativeGestures.next())
          else if (tap) performClick()
        }
      }
      return true
    }

    private fun expire(now: Long = SystemClock.uptimeMillis()) {
      val expiry = hold.expire(version, now) ?: return
      isPressed = false
      clearGesture()
      if (isShown && hasWindowFocus()) showMenu(holder, expiry)
    }

    override fun getAccessibilityClassName(): CharSequence =
      if (state.selecting) CheckBox::class.java.name else Button::class.java.name

    override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
      super.onInitializeAccessibilityNodeInfo(info)
      info.isCheckable = state.selecting && isEnabled
      info.isChecked = state.selecting && holder.check.isChecked
      info.text = holder.row?.title
      if (state.selecting) return
      left?.let { info.addAction(AccessibilityNodeInfo.AccessibilityAction(android.R.id.button1, it.accessibilityLabel)) }
      right?.let { info.addAction(AccessibilityNodeInfo.AccessibilityAction(android.R.id.button2, it.accessibilityLabel)) }
    }

    override fun performAccessibilityAction(action: Int, arguments: android.os.Bundle?): Boolean {
      if (!state.selecting) when (action) {
        android.R.id.button1 -> left?.let { send(holder, "left:" + it.action, NativeGestures.next()); return true }
        android.R.id.button2 -> right?.let { send(holder, "right:" + it.action, NativeGestures.next()); return true }
      }
      return super.performAccessibilityAction(action, arguments)
    }
  }

  companion object {
    private const val FILTER_MS = 240L // Core MOTION_MS.skipIn
    private const val CONTROL_MS = 180L // Core MOTION_MS.tabSwitch
    const val HEAD = 1
    const val ROW = 2
    const val FOOT = 3
    const val FILL = 4
  }
}

/**
 * What a row's cover shows, as the key its binding is kept by (#2252): the URI, the size it is
 * decoded at, and the artwork's revision. Cached artwork files are named by their content's hash
 * (`ArtworkUris.hashOf`), so an artwork edit (Fix Song, the tag editor) names a new file and a
 * new revision, and the cover is bound again; anything else about the row keeps the key, and the
 * cover is never asked for twice. A path that isn't cached artwork is its own revision.
 */
data class PlaylistCoverKey(val uri: String?, val size: Int, val revision: List<String>) {
  companion object {
    fun of(paths: List<String>, size: Int, packageName: String): PlaylistCoverKey {
      val revision = paths.map { ArtworkUris.hashOf(it) ?: it }
      if (paths.isEmpty()) return PlaylistCoverKey(null, size, revision)
      val authority = ArtworkUris.authority(packageName)
      val hash = paths.singleOrNull()?.let(ArtworkUris::hashOf)
      val uri = if (hash != null) "content://$authority/thumbnail/$hash"
        else ArtworkUris.forCovers(authority, paths.map { listOf(it) })
      return PlaylistCoverKey(uri, size, revision)
    }
  }
}
