package expo.modules.wavenative.home

import android.content.Context
import com.facebook.drawee.view.SimpleDraweeView
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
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
  private val onAction by EventDispatcher()
  private val host = HomeViewportHost()
  private val sections = LinkedHashMap<String, LinearLayout>()
  private val cards = LinkedHashMap<String, LinearLayout>()
  private val column = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
  private var revision = -1L
  private var actionSequence = 0L
  private var paletteColors = HomeViewportColors("#000000", "#202020", "#FFFFFF", "#AAAAAA", "#FFCC00")

  init { addView(column, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)) }

  fun setSnapshot(json: String?) {
    if (json == null) return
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
                ) }, card.optInt("width", 104))
            }, section.optInt("columns", 3), section.optJSONObject("action")?.let { action ->
              HomeViewportAction(action.getString("id"), action.getString("label"))
            })
        }
      })
      next
    } catch (_: Exception) { return }
    if (parsed.revision <= revision) return
    val changes = host.publish(parsed) ?: return
    val changed = changes.cardIds.toHashSet()
    val repaint = paletteColors != parsed.colors
    revision = parsed.revision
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
      val container = row.getChildAt(1) as ViewGroup
      val shelf = if (container is android.widget.HorizontalScrollView) container.getChildAt(0) as ViewGroup else container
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
          shelf.addView(card, targetIndex, cardLayout(item.presentation, item.width, item.ticket?.cardWidth))
        }
      }
      val shownCards = section.cards.map { it.id }.toSet()
      (0 until shelf.childCount).map(shelf::getChildAt)
        .filter { (it.tag as? String) !in shownCards }
        .forEach(shelf::removeView)
      if (column.indexOfChild(row) != index) {
        (row.parent as? LinearLayout)?.removeView(row)
        column.addView(row, index)
      }
    }
    scheduleLayout()
  }

  private val onContentHeight by EventDispatcher()
  private var lastHeight = -1
  private val sizeContent = Runnable {
    if (width <= 0) return@Runnable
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
      setPadding(dp(24), dp(20), dp(16), dp(8))
      addView(TextView(context).apply { textSize = 20f; tag = "section-title" }, LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
      addView(Button(context).apply { tag = "section-action"; setBackgroundColor(Color.TRANSPARENT); textSize = 13f })
    })
    if (presentation == "song") {
      addView(GridLayout(context).apply { columnCount = 3; useDefaultMargins = false })
    } else {
      val shelf = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL }
      if (presentation == "dj") addView(shelf) else addView(android.widget.HorizontalScrollView(context).apply {
        isHorizontalScrollBarEnabled = false
        clipToPadding = false
        addView(shelf)
      })
    }
  }

  private fun createCard(id: String, sectionId: String) = LinearLayout(context).apply {
    orientation = if (sectionId == "upcoming-shows" || sectionId == "dj") LinearLayout.HORIZONTAL else LinearLayout.VERTICAL
    gravity = Gravity.CENTER_VERTICAL
    if (sectionId == "dj") { setPadding(dp(24), dp(16), dp(16), dp(16)); minimumHeight = dp(168) }
    else if (sectionId != "upcoming-shows") setPadding(dp(12), dp(12), dp(12), dp(12))
    isFocusable = true
    isClickable = true
    tag = id
    setOnClickListener { dispatch(id, "press") }
    setOnLongClickListener { dispatch(id, "longPress"); true }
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
      addView(TicketPerforation(context).apply { tag = "perforation" }, LinearLayout.LayoutParams(dp(16), LayoutParams.MATCH_PARENT))
      val body = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(12), dp(16), dp(12))
        layoutParams = LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f)
      }
      val identity = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
      val avatar = android.widget.FrameLayout(context).apply {
        tag = "avatar"
        background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(Color.parseColor(paletteColors.background)) }
        addView(SimpleDraweeView(context).apply { scaleType = ImageView.ScaleType.CENTER_CROP; tag = "artwork" }, android.widget.FrameLayout.LayoutParams(dp(40), dp(40)))
        addView(TextView(context).apply { gravity = Gravity.CENTER; textSize = 18f; tag = "initial" }, android.widget.FrameLayout.LayoutParams(dp(40), dp(40)))
      }
      identity.addView(avatar, LinearLayout.LayoutParams(dp(40), dp(40)))
      identity.addView(TextView(context).apply { textSize = 16f; typeface = android.graphics.Typeface.create("sans-serif-medium", 0); setPadding(dp(8), 0, 0, 0); tag = "title" })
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
      addView(TextView(context).apply { textSize = if (sectionId == "dj") 26f else 16f; setPadding(0, dp(8), 0, dp(3)); tag = "title" })
      addView(TextView(context).apply { textSize = 13f; tag = "detail" })
      addView(TextView(context).apply { textSize = 13f; tag = "hint" })
      addView(LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL; tag = "actions" })
    }
  }

  private fun bindCard(view: LinearLayout, card: HomeViewportCard) {
    view.contentDescription = card.accessibilityLabel
    view.isSelected = card.selected
    view.isClickable = card.actions.any { it.id == "press" && !it.busy }
    view.isLongClickable = card.actions.any { it.id == "longPress" && !it.busy }
    val moreActions = card.actions.firstOrNull { it.id == "longPress" }?.label
    view.setAccessibilityDelegate(object : android.view.View.AccessibilityDelegate() {
      override fun onInitializeAccessibilityNodeInfo(hostView: android.view.View, info: AccessibilityNodeInfo) {
        super.onInitializeAccessibilityNodeInfo(hostView, info)
        info.className = Button::class.java.name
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
    view.background = backdrop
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
      view.findViewWithTag<SimpleDraweeView>("artwork").apply { setImageURI(card.artwork); visibility = if (card.artwork == null) android.view.View.GONE else android.view.View.VISIBLE }
      view.findViewWithTag<TextView>("city").apply { text = ticket.city; setTextColor(Color.parseColor(paletteColors.foreground)) }
      view.findViewWithTag<TextView>("venue").apply { text = ticket.venue; setTextColor(Color.parseColor(paletteColors.secondary)) }
    } else {
      view.findViewWithTag<SimpleDraweeView>("artwork").apply {
        setImageURI(card.artwork)
        visibility = if (card.artwork == null && card.presentation != "song") android.view.View.GONE else android.view.View.VISIBLE
        if (card.presentation == "song") layoutParams = LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, dp(card.width - 24))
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
    actionPanel?.removeAllViews()
    extras.forEach { action ->
      val button = Button(context).apply {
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
      if (actionPanel == null) view.addView(button) else actionPanel.addView(button)
    }
    view.layoutParams = cardLayout(card.presentation, card.width, card.ticket?.cardWidth)
  }

  private fun dispatch(cardId: String, action: String) {
    val current = host.snapshot() ?: return
    val sectionAction = current.sections.firstOrNull { it.id == cardId }?.action?.id == action
    val cardAction = current.sections.asSequence().flatMap { it.cards.asSequence() }
      .firstOrNull { it.id == cardId }?.actions?.any { it.id == action && !it.busy } == true
    if (!sectionAction && !cardAction) return
    actionSequence += 1
    onAction(mapOf("requestId" to actionSequence.toDouble(), "revision" to current.revision.toDouble(), "cardId" to cardId, "action" to action))
  }

  private fun cardLayout(presentation: String, width: Int = 104, showWidth: Int? = null): ViewGroup.LayoutParams =
    if (presentation == "song") {
      GridLayout.LayoutParams(GridLayout.spec(GridLayout.UNDEFINED), GridLayout.spec(GridLayout.UNDEFINED)).apply {
        this.width = dp(width)
        height = LayoutParams.WRAP_CONTENT
        setMargins(0, 0, 0, dp(8))
      }
    } else {
      LinearLayout.LayoutParams(
        if (presentation == "dj") LayoutParams.MATCH_PARENT else dp(showWidth ?: 280),
        LayoutParams.WRAP_CONTENT,
      ).apply { marginStart = dp(8); marginEnd = dp(8) }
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
