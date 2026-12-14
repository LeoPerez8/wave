package expo.modules.wavenative.home

import android.content.Context
import com.facebook.drawee.view.SimpleDraweeView
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.SystemClock
import android.view.Gravity
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.view.View
import androidx.recyclerview.widget.RecyclerView
import androidx.recyclerview.widget.LinearLayoutManager
import com.facebook.drawee.backends.pipeline.Fresco
import com.facebook.imagepipeline.common.ResizeOptions
import com.facebook.imagepipeline.request.ImageRequestBuilder
import android.net.Uri
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Button
import android.widget.GridLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.view.ViewGroup
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import org.json.JSONObject

/** A recycled native Home shelf. The surrounding screen owns vertical scrolling. */
class HomeViewportView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true
  private val onAction by EventDispatcher()
  private val host = HomeViewportHost()
  private val sections = LinkedHashMap<String, LinearLayout>()
  private val cards = LinkedHashMap<String, LinearLayout>()
  private val column = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
  private var revision = -1L
  private var longPressDelayMs = 500L
  private var actionSequence = 0L
  private var paletteColors = HomeViewportColors("#000000", "#202020", "#FFFFFF", "#AAAAAA", "#FFCC00")

  init { addView(column, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)) }

  // React reserves the shelf's height. Do not build hidden carousel pages or lower
  // shelves until their scroll parents expose them. Supersede pending work in place.
  private var pending: String? = null
  private val visible = android.graphics.Rect()
  private val beforeDraw = object : android.view.ViewTreeObserver.OnPreDrawListener {
    override fun onPreDraw(): Boolean {
      val json = pending
      if (json != null && isShown && getLocalVisibleRect(visible)) {
        viewTreeObserver.removeOnPreDrawListener(this)
        pending = null
        publish(json)
        removeCallbacks(sizeContent)
        sizeContent.run()
      }
      return true
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (pending != null) viewTreeObserver.addOnPreDrawListener(beforeDraw)
  }

  override fun onDetachedFromWindow() {
    viewTreeObserver.removeOnPreDrawListener(beforeDraw)
    removeCallbacks(sizeContent)
    super.onDetachedFromWindow()
  }

  fun setSnapshot(json: String?) {
    if (json == null) return
    if (pending == null && isAttachedToWindow) viewTreeObserver.addOnPreDrawListener(beforeDraw)
    pending = json
    invalidate()
  }

  private fun publish(json: String) {
    val data = try { JSONObject(json) } catch (_: Exception) { return }
    val parsed = try {
      val palette = data.getJSONObject("colors")
      val nextColors = HomeViewportColors(palette.getString("background"), palette.getString("fill"),
        palette.getString("foreground"), palette.getString("secondary"), palette.getString("accent"))
      val next = HomeViewportSnapshot(data.getLong("revision"), nextColors, data.getJSONArray("sections").let { array ->
        List(array.length()) { index ->
          val section = array.getJSONObject(index)
          val rows = section.getJSONArray("cards")
          HomeViewportSection(section.getString("id"), section.getString("title"), section.getString("presentation"),
            List(rows.length()) { cardIndex ->
              val card = rows.getJSONObject(cardIndex)
              val actions = card.getJSONArray("actions")
              HomeViewportCard(card.getString("id"), card.getString("presentation"), card.getString("title"),
                card.optString("detail"), card.optString("artwork").takeUnless { it.isEmpty() || it == "null" },
                card.getString("accessibilityLabel"), List(actions.length()) { actionIndex ->
                  val action = actions.getJSONObject(actionIndex)
                  HomeViewportAction(action.getString("id"), action.getString("label"), action.optBoolean("busy", false))
                }, card.optBoolean("selected", false), card.optString("hint").takeUnless { it.isEmpty() || it == "null" },
                card.optJSONObject("ticket")?.let { ticket -> HomeViewportTicket(
                  ticket.getString("day"), ticket.getString("month"), ticket.getString("weekday"),
                  if (ticket.isNull("time")) null else ticket.getString("time"),
                  ticket.getString("city"), ticket.getString("venue"), ticket.getInt("cardWidth"), ticket.getInt("stubWidth"),
                ) }, card.optInt("width", 104), card.optBoolean("selecting"))
            }, section.optInt("columns", 3), section.optJSONObject("action")?.let { action ->
              HomeViewportAction(action.getString("id"), action.getString("label"))
            }, section.optInt("start"), section.optInt("total", rows.length()))
        }
      })
      next
    } catch (_: Exception) { return }
    if (parsed.revision <= revision) return
    val changes = host.publish(parsed) ?: return
    val changed = changes.cardIds.toHashSet()
    val repaint = paletteColors != parsed.colors
    revision = parsed.revision
    longPressDelayMs = data.optLong("longPressDelayMs", 500L).coerceIn(50L, 500L)
    paletteColors = parsed.colors
    val sectionIds = parsed.sections.map { it.id }.toSet()
    sections.keys.filter { it !in sectionIds }.forEach { id -> sections.remove(id)?.let(column::removeView) }
    val cardIds = parsed.sections.flatMap { it.cards }.map { it.id }.toSet()
    cards.keys.filter { it !in cardIds }.forEach { id ->
      cards.remove(id)?.let { card -> (card.parent as? ViewGroup)?.removeView(card) }
    }
    parsed.sections.forEachIndexed { index, section ->
      val row = sections.getOrPut(section.id) { createSection(section.presentation) }
      val header = row.getChildAt(0) as LinearLayout
      header.visibility = if (section.presentation == "song" || section.title.isBlank()) android.view.View.GONE else android.view.View.VISIBLE
      val heading = header.findViewWithTag<TextView>("section-title")
      heading.text = section.title
      heading.visibility = if (section.title.isBlank()) android.view.View.GONE else android.view.View.VISIBLE
      heading.setTextColor(Color.parseColor(paletteColors.foreground))
      val sectionAction = header.findViewWithTag<Button>("section-action")
      sectionAction.visibility = if (section.action == null) android.view.View.GONE else android.view.View.VISIBLE
      section.action?.let { action ->
        sectionAction.text = action.label
        sectionAction.transformationMethod = null
        sectionAction.contentDescription = action.label
        sectionAction.setTextColor(Color.parseColor(paletteColors.secondary))
        sectionAction.minHeight = dp(48)
        sectionAction.minWidth = dp(48)
        sectionAction.setOnClickListener { dispatch(section.id, action.id) }
      }
      val shelf = row.getChildAt(1) as ViewGroup
      if (shelf is RecyclerView) {
        (shelf.adapter as Tickets).submit(section, repaint)
      } else {
        if (shelf is GridLayout && shelf.columnCount != section.columns) {
          shelf.removeAllViews()
          shelf.columnCount = section.columns
        }
        section.cards.forEachIndexed { targetIndex, item ->
          val card = cards.getOrPut(item.id) { createCard(item.id, section.id) }
          if (repaint || item.id in changed) bindCard(card, item)
          val oldIndex = shelf.indexOfChild(card)
          if (oldIndex != targetIndex) {
            (card.parent as? ViewGroup)?.removeView(card)
            shelf.addView(card, targetIndex, cardLayout(item.presentation, item.width))
          }
        }
        val shownCards = section.cards.map { it.id }.toSet()
        (0 until shelf.childCount).map(shelf::getChildAt)
          .filter { (it.tag as? String) !in shownCards }
          .forEach(shelf::removeView)
      }
      if (shelf is GridLayout) {
        section.cards.forEachIndexed { i, item ->
          val params = cards.getValue(item.id).layoutParams as GridLayout.LayoutParams
          params.setMargins(0, 0, if ((i + 1) % section.columns == 0) 0 else dp(8),
            if (i / section.columns == section.cards.lastIndex / section.columns) 0 else dp(8))
        }
        shelf.requestLayout()
      }
      if (column.indexOfChild(row) != index) {
        (row.parent as? LinearLayout)?.removeView(row)
        column.addView(row, index)
      }
    }
  }

  private val onContentHeight by EventDispatcher()
  private var lastHeight = -1
  private val sizeContent = Runnable {
    if (width <= 0 || revision < 0) return@Runnable
    column.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED))
    column.layout(0, 0, width, column.measuredHeight)
    if (lastHeight != column.measuredHeight) {
      lastHeight = column.measuredHeight
      onContentHeight(mapOf("height" to lastHeight / resources.displayMetrics.density))
    }
  }

  private fun scheduleLayout() {
    removeCallbacks(sizeContent)
    post(sizeContent)
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    if (w != oldw) scheduleLayout()
  }

  private fun createSection(presentation: String) = LinearLayout(context).apply {
    orientation = LinearLayout.VERTICAL
    addView(LinearLayout(context).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setPadding(dp(24), 0, dp(16), dp(12))
      addView(TextView(context).apply { textSize = 20f; tag = "section-title"; androidx.core.view.ViewCompat.setAccessibilityHeading(this, true) }, LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
      addView(Button(context).apply { tag = "section-action"; setBackgroundColor(Color.TRANSPARENT); textSize = 13f })
    })
    if (presentation == "song") {
      addView(GridLayout(context).apply { columnCount = 3; useDefaultMargins = false })
    } else {
      if (presentation == "dj") addView(LinearLayout(context)) else addView(ticketRow())
    }
  }

  private fun ticketRow() = RecyclerView(context).apply {
    val manager = LinearLayoutManager(context, RecyclerView.HORIZONTAL, false)
    layoutManager = manager
    adapter = Tickets(manager)
    itemAnimator = null
    isNestedScrollingEnabled = false
    clipToPadding = false
    setPadding(dp(24), 0, dp(8), 0)
    // Reserve two lines per label even while a shorter ticket scrolls past.
    val scale = resources.configuration.fontScale.coerceAtLeast(1f)
    layoutParams = LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, dp(80 + kotlin.math.ceil(120 * scale).toInt()))
    addOnScrollListener(object : RecyclerView.OnScrollListener() {
      override fun onScrolled(view: RecyclerView, dx: Int, dy: Int) {
        (adapter as Tickets).requestWindow()
      }
    })
  }

  private class TicketHolder(val ticket: LinearLayout) : RecyclerView.ViewHolder(ticket)

  private inner class Tickets(private val manager: LinearLayoutManager) : RecyclerView.Adapter<TicketHolder>() {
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
      if ((current.start == 0 || first >= current.start + buffer) &&
          (end == current.total || last < end - buffer)) return
      requested = first
      onContentHeight(mapOf("first" to first, "height" to 0))
    }

    fun submit(next: HomeViewportSection, repaint: Boolean) {
      val old = data
      val first = manager.findFirstVisibleItemPosition()
      val offset = manager.findViewByPosition(first)?.let { manager.getDecoratedLeft(it) - manager.paddingLeft }
      data = next
      requested = -1
      val previousCount = old?.total ?: 0
      if (next.total > previousCount) notifyItemRangeInserted(previousCount, next.total - previousCount)
      if (next.total < previousCount) notifyItemRangeRemoved(next.total, previousCount - next.total)
      if (old == null) return
      // Only compare the two published windows, even on a jump across thousands of tickets.
      val common = minOf(previousCount, next.total)
      val resized = old.cards.firstOrNull()?.ticket?.cardWidth != next.cards.firstOrNull()?.ticket?.cardWidth
      if (resized) notifyItemRangeChanged(0, common)
      else {
        old.cards.forEachIndexed { i, card ->
          val at = old.start + i
          if (at < common && (repaint || next.cardAt(at) != card)) notifyItemChanged(at)
        }
        next.cards.indices.forEach { i ->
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
      TicketHolder(createCard("", "upcoming-shows"))

    override fun onBindViewHolder(holder: TicketHolder, position: Int) {
      val section = data ?: return
      val card = section.cardAt(position)
      val ticket = holder.ticket
      val params = ticket.layoutParams as? RecyclerView.LayoutParams
        ?: RecyclerView.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.MATCH_PARENT)
      params.width = dp(section.cards.first().ticket!!.cardWidth)
      params.marginEnd = dp(16)
      ticket.layoutParams = params
      if (card == null) {
        onViewRecycled(holder)
        ticket.visibility = View.INVISIBLE
        return
      }
      ticket.visibility = View.VISIBLE
      bindCard(ticket, card)
    }

    override fun onViewRecycled(holder: TicketHolder) {
      holder.ticket.apply {
        cancelPendingInputEvents()
        tag = null
        contentDescription = null
        isClickable = false
        isLongClickable = false
        findViewWithTag<SimpleDraweeView>("artwork").apply { controller = null; contentDescription = null }
      }
    }
  }

  private inner class CardView(context: Context) : LinearLayout(context) {
    private val press = HomeCardPress(ViewConfiguration.get(context).scaledTouchSlop)
    private val timeout = Runnable {
      if (isShown && isEnabled && isLongClickable &&
          press.timeout(revision, SystemClock.uptimeMillis()) == HomePressAction.HOLD) {
        performLongClick()
      }
    }

    private fun cancelPress() {
      removeCallbacks(timeout)
      press.cancel()
    }

    override fun onCancelPendingInputEvents() {
      super.onCancelPendingInputEvents()
      cancelPress()
    }

    override fun onDetachedFromWindow() {
      cancelPress()
      super.onDetachedFromWindow()
    }

    // Own touch timing only. Keyboard and TalkBack keep the labelled View actions.
    override fun onTouchEvent(event: MotionEvent): Boolean {
      when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          cancelPress()
          if (!isEnabled || (!isClickable && !isLongClickable)) return false
          val delay = longPressDelayMs.takeIf { isLongClickable }
          press.down(revision, event.downTime, delay, event.x, event.y)
          if (delay != null) handler?.postAtTime(timeout, event.downTime + delay)
        }
        MotionEvent.ACTION_MOVE, MotionEvent.ACTION_UP -> {
          for (i in 0 until event.historySize) {
            if (!press.move(event.getHistoricalX(i), event.getHistoricalY(i))) {
              cancelPress()
              return true
            }
          }
          if (!press.move(event.x, event.y) || !isEnabled || !isShown) cancelPress()
          else if (event.actionMasked == MotionEvent.ACTION_UP) {
            removeCallbacks(timeout)
            when (press.up(revision, event.eventTime)) {
              HomePressAction.HOLD -> if (isLongClickable) performLongClick()
              HomePressAction.TAP -> if (isClickable) performClick()
              null -> Unit
            }
          }
        }
        else -> cancelPress()
      }
      return true
    }
  }

  private fun createCard(id: String, sectionId: String) = CardView(context).apply {
    orientation = if (sectionId == "upcoming-shows" || sectionId == "dj") LinearLayout.HORIZONTAL else LinearLayout.VERTICAL
    gravity = Gravity.CENTER_VERTICAL
    if (sectionId == "dj") { setPadding(dp(20), dp(20), dp(20), dp(20)); minimumHeight = dp(168) }
    isFocusable = true
    isClickable = true
    tag = id
    setOnClickListener { (tag as? String)?.let { dispatch(it, "press") } }
    setOnLongClickListener { (tag as? String)?.let { dispatch(it, "longPress") }; true }
    if (sectionId == "upcoming-shows") {
      val stub = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER
        setPadding(dp(8), dp(12), dp(8), dp(12))
        layoutParams = LinearLayout.LayoutParams(dp(78), LayoutParams.MATCH_PARENT)
        tag = "date-stub"
      }
      stub.addView(TextView(context).apply { textSize = 26f; typeface = android.graphics.Typeface.create("sans-serif-light", 0); tag = "day" })
      stub.addView(TextView(context).apply { textSize = 12f; letterSpacing = .08f; tag = "month" })
      stub.addView(TextView(context).apply { textSize = 13f; tag = "weekday" })
      stub.addView(TextView(context).apply { textSize = 13f; tag = "time" })
      addView(stub)
      addView(TicketPerforation(context).apply { tag = "perforation" }, LinearLayout.LayoutParams(dp(16), LayoutParams.MATCH_PARENT).apply { setMargins(-dp(8), 0, -dp(8), 0) })
      val body = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(16), dp(16), dp(16))
        layoutParams = LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f)
      }
      val identity = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
      val avatar = android.widget.FrameLayout(context).apply {
        tag = "avatar"; clipToOutline = true
        background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(Color.parseColor(paletteColors.background)) }
        addView(SimpleDraweeView(context).apply { scaleType = ImageView.ScaleType.CENTER_CROP; tag = "artwork" }, android.widget.FrameLayout.LayoutParams(dp(40), dp(40)))
        addView(TextView(context).apply { gravity = Gravity.CENTER; textSize = 18f; tag = "initial" }, android.widget.FrameLayout.LayoutParams(dp(40), dp(40)))
      }
      identity.addView(avatar, LinearLayout.LayoutParams(dp(40), dp(40)))
      identity.addView(TextView(context).apply { textSize = 16f; typeface = android.graphics.Typeface.create("sans-serif-medium", 0); setPadding(0, dp(8), 0, 0); tag = "title" })
      body.addView(identity)
      body.addView(TextView(context).apply { textSize = 13f; tag = "city" })
      body.addView(TextView(context).apply { textSize = 13f; tag = "venue" })
      addView(body)
    } else if (sectionId == "dj") {
      val text = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER_VERTICAL
        layoutParams = LinearLayout.LayoutParams(0, LayoutParams.MATCH_PARENT, 1f)
      }
      text.addView(TextView(context).apply { textSize = 26f; typeface = android.graphics.Typeface.create("sans-serif-light", 0); tag = "title" })
      text.addView(TextView(context).apply { textSize = 13f; tag = "detail" })
      text.addView(TextView(context).apply { textSize = 14f; setPadding(0, dp(12), 0, 0); tag = "hint" })
      text.addView(LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL; tag = "actions" })
      addView(text)
      addView(SimpleDraweeView(context).apply {
        scaleType = ImageView.ScaleType.CENTER_CROP
        background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(Color.parseColor(paletteColors.background)) }
        tag = "artwork"
      }, LinearLayout.LayoutParams(dp(104), dp(104)))
    } else {
      addView(SimpleDraweeView(context).apply {
        contentDescription = null
        scaleType = ImageView.ScaleType.CENTER_CROP
        tag = "artwork"
      }, LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, dp(if (sectionId == "dj") 96 else 88)))
      addView(TextView(context).apply { textSize = if (sectionId == "dj") 26f else 16f; setPadding(0, dp(8), 0, 0); tag = "title" })
      addView(TextView(context).apply { textSize = 13f; tag = "detail" })
      addView(TextView(context).apply { textSize = 13f; tag = "hint" })
      addView(LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL; tag = "actions" })
    }
  }

  private fun bindCard(view: LinearLayout, card: HomeViewportCard) {
    view.cancelPendingInputEvents()
    if (view.tag != card.id) {
      view.isPressed = false
      view.tag = card.id
    }
    view.contentDescription = card.accessibilityLabel
    view.isSelected = card.selected
    view.isClickable = card.actions.any { it.id == "press" && !it.busy }
    view.isLongClickable = !card.selecting && card.actions.any { it.id == "longPress" && !it.busy }
    val moreActions = card.actions.firstOrNull { it.id == "longPress" && view.isLongClickable }?.label
    view.setAccessibilityDelegate(object : android.view.View.AccessibilityDelegate() {
      override fun onInitializeAccessibilityNodeInfo(hostView: android.view.View, info: AccessibilityNodeInfo) {
        super.onInitializeAccessibilityNodeInfo(hostView, info)
        info.className = if (card.selecting) android.widget.CheckBox::class.java.name else Button::class.java.name
        info.isCheckable = card.selecting
        info.isChecked = card.selected
        card.actions.firstOrNull { it.id == "press" && view.isClickable }?.let {
          info.addAction(AccessibilityNodeInfo.AccessibilityAction(AccessibilityNodeInfo.ACTION_CLICK, it.label))
        }
        info.contentDescription = hostView.contentDescription
        info.isSelected = hostView.isSelected
        if (moreActions != null) info.addAction(
          AccessibilityNodeInfo.AccessibilityAction(AccessibilityNodeInfo.ACTION_LONG_CLICK, moreActions),
        )
      }
    })
    val backdrop = GradientDrawable().apply {
      setColor(if (card.presentation == "song") Color.TRANSPARENT else Color.parseColor(paletteColors.fill))
      cornerRadius = dp(if (card.presentation == "dj") 24 else if (card.presentation == "show") 0 else 6).toFloat()
      if (card.selected) setStroke(dp(2), Color.parseColor(paletteColors.accent))
    }
    if (card.presentation == "song") view.foreground = if (card.selected) backdrop else null
    else view.background = backdrop
    val lines = if (card.ticket != null) 2 else 1
    if (card.presentation != "dj") {
      for (label in listOf("title", "detail", "city", "venue")) {
        view.findViewWithTag<TextView>(label)?.apply {
          maxLines = lines
          ellipsize = android.text.TextUtils.TruncateAt.END
          includeFontPadding = false
        }
      }
    }
    if (card.ticket != null) {
      val ticket = card.ticket
      view.findViewWithTag<TextView>("day").apply { text = ticket.day; setTextColor(Color.parseColor(paletteColors.foreground)) }
      view.findViewWithTag<TextView>("month").apply { text = ticket.month.uppercase(); setTextColor(Color.parseColor(paletteColors.foreground)) }
      view.findViewWithTag<TextView>("weekday").apply { text = ticket.weekday; setTextColor(Color.parseColor(paletteColors.secondary)) }
      view.findViewWithTag<TextView>("time").apply {
        text = ticket.time.orEmpty()
        typeface = android.graphics.Typeface.create("sans-serif-medium", 0)
        setTextColor(Color.parseColor(paletteColors.foreground))
        visibility = if (ticket.time == null) android.view.View.GONE else android.view.View.VISIBLE
      }
      view.findViewWithTag<android.view.View>("date-stub").layoutParams = LinearLayout.LayoutParams(dp(ticket.stubWidth), LayoutParams.MATCH_PARENT)
      (view.findViewWithTag<android.view.View>("perforation") as TicketPerforation).setGround(Color.parseColor(paletteColors.background))
      view.findViewWithTag<TextView>("title").apply { text = card.title; setTextColor(Color.parseColor(paletteColors.foreground)) }
      view.findViewWithTag<TextView>("initial").apply { visibility = if (card.artwork == null) android.view.View.VISIBLE else android.view.View.GONE; text = card.title.take(1).uppercase(); setTextColor(Color.parseColor(paletteColors.foreground)) }
      view.findViewWithTag<SimpleDraweeView>("artwork").apply { loadCover(card); visibility = if (card.artwork == null) android.view.View.GONE else android.view.View.VISIBLE }
      view.findViewWithTag<TextView>("city").apply { text = ticket.city; setTextColor(Color.parseColor(paletteColors.foreground)) }
      view.findViewWithTag<TextView>("venue").apply { text = ticket.venue; setTextColor(Color.parseColor(paletteColors.secondary)) }
    } else {
      view.findViewWithTag<SimpleDraweeView>("artwork").apply {
        loadCover(card)
        visibility = if (card.artwork == null && card.presentation != "song") android.view.View.GONE else android.view.View.VISIBLE
        if (card.presentation == "song") layoutParams = LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, dp(card.width))
        clipToOutline = true
        background = GradientDrawable().apply {
          if (card.presentation == "dj") shape = GradientDrawable.OVAL else cornerRadius = dp(8).toFloat()
          setColor(Color.parseColor(if (card.presentation == "song") paletteColors.fill else paletteColors.background))
        }
      }
      view.findViewWithTag<TextView>("title").apply { text = card.title; setTextColor(Color.parseColor(paletteColors.foreground)) }
      view.findViewWithTag<TextView>("detail").apply {
        text = card.detail
        setTextColor(Color.parseColor(paletteColors.secondary))
        visibility = if (card.detail.isBlank()) android.view.View.GONE else android.view.View.VISIBLE
      }
      view.findViewWithTag<TextView>("hint").apply {
        text = card.hint.orEmpty()
        setTextColor(Color.parseColor(paletteColors.accent))
        visibility = if (card.hint == null) android.view.View.GONE else android.view.View.VISIBLE
      }
    }
    val extras = card.actions.filter { it.id != "press" && it.id != "longPress" }
    val actionPanel = view.findViewWithTag<LinearLayout>("actions")
    if (actionPanel != null && actionPanel.childCount > extras.size) {
      actionPanel.removeViews(extras.size, actionPanel.childCount - extras.size)
    }
    extras.forEachIndexed { index, action ->
      val button = (actionPanel?.getChildAt(index) as? Button) ?: Button(context)
      button.apply {
        tag = "action"
        text = action.label
        transformationMethod = null
        contentDescription = action.label
        isEnabled = !action.busy
        minHeight = dp(48)
        minWidth = dp(48)
        setTextColor(Color.parseColor(paletteColors.accent))
        setBackgroundColor(Color.TRANSPARENT)
        setOnClickListener { dispatch(card.id, action.id) }
      }
      if (button.parent == null) (actionPanel ?: view).addView(button)
    }
    if (card.ticket == null) view.layoutParams = cardLayout(card.presentation, card.width)
  }

  private val imageRequests = java.util.WeakHashMap<SimpleDraweeView, Pair<String, Int>>()

  private fun SimpleDraweeView.loadCover(card: HomeViewportCard) {
    val edge = dp(when (card.presentation) {
      "show" -> 40
      "dj" -> 104
      else -> card.width
    }).coerceAtLeast(1)
    val uri = card.artwork
    if (uri != null && controller != null && imageRequests[this] == (uri to edge)) return
    if (uri == null) {
      imageRequests.remove(this)
      controller = null
      return
    }
    imageRequests[this] = uri to edge
    val request = ImageRequestBuilder.newBuilderWithSource(Uri.parse(uri))
      .setResizeOptions(ResizeOptions(edge, edge)).build()
    controller = Fresco.newDraweeControllerBuilder().setOldController(controller)
      .setImageRequest(request).build()
  }

  private fun dispatch(cardId: String, action: String) {
    if (pending != null) return
    val current = host.snapshot() ?: return
    val sectionAction = current.sections.firstOrNull { it.id == cardId }?.action?.id == action
    val cardAction = current.sections.asSequence().flatMap { it.cards.asSequence() }
      .firstOrNull { it.id == cardId }?.actions?.any { it.id == action && !it.busy } == true
    if (!sectionAction && !cardAction) return
    actionSequence += 1
    onAction(mapOf("requestId" to actionSequence.toDouble(), "revision" to current.revision.toDouble(), "cardId" to cardId, "action" to action))
  }

  private fun cardLayout(presentation: String, width: Int = 104): ViewGroup.LayoutParams =
    if (presentation == "song") {
      GridLayout.LayoutParams(GridLayout.spec(GridLayout.UNDEFINED), GridLayout.spec(GridLayout.UNDEFINED)).apply {
        this.width = dp(width)
        height = LayoutParams.WRAP_CONTENT
        setMargins(0, 0, 0, dp(8))
      }
    } else {
      LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
    }

  private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()
}

private class TicketPerforation(context: Context) : android.view.View(context) {
  private val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
    color = Color.BLACK
    strokeWidth = 2f * resources.displayMetrics.density
    pathEffect = android.graphics.DashPathEffect(floatArrayOf(2f * resources.displayMetrics.density, 4f * resources.displayMetrics.density), 0f)
  }
  private val notchPaint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply { color = Color.BLACK }

  override fun onDraw(canvas: android.graphics.Canvas) {
    super.onDraw(canvas)
    val x = width / 2f
    val radius = 8f * resources.displayMetrics.density
    canvas.drawCircle(x, 0f, radius, notchPaint)
    canvas.drawCircle(x, height.toFloat(), radius, notchPaint)
    canvas.drawLine(x, radius, x, height - radius, paint)
  }

  fun setGround(color: Int) { paint.color = color; notchPaint.color = color; invalidate() }
}
