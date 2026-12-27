package expo.modules.wavenative.home

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.SystemClock
import android.text.TextUtils
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Button
import android.widget.CheckBox
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import com.facebook.drawee.backends.pipeline.Fresco
import com.facebook.drawee.view.SimpleDraweeView
import com.facebook.imagepipeline.common.ResizeOptions
import com.facebook.imagepipeline.request.ImageRequestBuilder

/** What a card asks of the shelf it sits in: the revision and hold delay, and where its gestures go. */
internal interface HomeCardOwner {
  val revision: Long
  val longPressDelayMs: Long
  fun press(card: HomeCardView)
  fun hold(card: HomeCardView)
}

/**
 * A recycled Home card. Every child is a typed field made once with the card, and binding only
 * sets text, integer colours and the drawables and accessibility delegate the card already owns:
 * nothing is looked up, parsed or allocated per bind.
 */
internal abstract class HomeCardView(context: Context, private val owner: HomeCardOwner) : LinearLayout(context) {
  protected val density = resources.displayMetrics.density
  /** The card's ground and selection ring, mutated in place on every bind. */
  val backdrop = GradientDrawable()
  var card: HomeViewportCard? = null
    private set
  private val press = HomeCardPress(ViewConfiguration.get(context).scaledTouchSlop)
  private val timeout = Runnable {
    if (isShown && isEnabled && isLongClickable &&
        press.timeout(owner.revision, SystemClock.uptimeMillis()) == HomePressAction.HOLD) {
      performLongClick()
    }
  }
  private val accessibility = object : View.AccessibilityDelegate() {
    override fun onInitializeAccessibilityNodeInfo(host: View, info: AccessibilityNodeInfo) {
      super.onInitializeAccessibilityNodeInfo(host, info)
      val shown = card ?: return
      info.className = if (shown.selecting) CheckBox::class.java.name else Button::class.java.name
      info.isCheckable = shown.selecting
      info.isChecked = shown.selected
      if (isClickable) info.addAction(AccessibilityNodeInfo.AccessibilityAction(AccessibilityNodeInfo.ACTION_CLICK, shown.pressLabel))
      val hold = shown.menuLabel
      if (isLongClickable && hold != null) info.addAction(AccessibilityNodeInfo.AccessibilityAction(AccessibilityNodeInfo.ACTION_LONG_CLICK, hold))
    }
  }

  init {
    isFocusable = true
    accessibilityDelegate = accessibility
    setOnClickListener { owner.press(this) }
    setOnLongClickListener { owner.hold(this); true }
  }

  fun dp(value: Int) = (value * density).toInt()

  fun bind(next: HomeViewportCard, colors: HomeViewportColors) {
    if (card?.id != next.id) {
      cancelPress()
      isPressed = false
    }
    card = next
    contentDescription = next.accessibilityLabel
    isSelected = next.selected
    isClickable = true
    isLongClickable = next.holds
    bindContent(next, colors)
  }

  /** Forgets the card when its holder is recycled: no tap or hold reaches the shelf from it. */
  fun unbind() {
    cancelPress()
    card = null
    contentDescription = null
    isClickable = false
    isLongClickable = false
    unbindContent()
  }

  protected abstract fun bindContent(card: HomeViewportCard, colors: HomeViewportColors)
  protected open fun unbindContent() = Unit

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
        if (!isEnabled || card == null || (!isClickable && !isLongClickable)) return false
        val delay = owner.longPressDelayMs.takeIf { isLongClickable }
        press.down(owner.revision, event.downTime, delay, event.x, event.y)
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
          when (press.up(owner.revision, event.eventTime)) {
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

  /** A text line made once: its size, weight and line limit never change while it is recycled. */
  protected fun line(size: Float, lines: Int, face: Typeface? = null) = TextView(context).apply {
    textSize = size
    maxLines = lines
    ellipsize = TextUtils.TruncateAt.END
    includeFontPadding = false
    if (face != null) typeface = face
  }

  /**
   * A cover whose request is resubmitted only when its URI, revision or decoded edge changes. A
   * new revision at the same URI (an artist photo fetched again keeps its path) first drops the
   * cached image, so the edit shows at once instead of Fresco's copy of the old one.
   */
  class Cover(context: Context) : SimpleDraweeView(context) {
    private var uri: String? = null
    private var revision: String? = null
    private var edge = 0

    init { scaleType = ImageView.ScaleType.CENTER_CROP }

    fun load(next: String?, nextRevision: String?, nextEdge: Int) {
      if (next == uri && nextRevision == revision && nextEdge == edge && (next == null || controller != null)) return
      if (next != null && next == uri && nextRevision != revision) evict(Uri.parse(next))
      uri = next
      revision = nextRevision
      edge = nextEdge
      controller = next?.let {
        val request = ImageRequestBuilder.newBuilderWithSource(Uri.parse(it))
          .setResizeOptions(ResizeOptions(nextEdge, nextEdge)).build()
        Fresco.newDraweeControllerBuilder().setOldController(controller).setImageRequest(request).build()
      }
    }

    fun clear() {
      uri = null
      revision = null
      edge = 0
      controller = null
    }
  }

  companion object {
    /** Drops [Uri]'s images from Fresco's caches; tests watch it. */
    @JvmStatic var evict: (Uri) -> Unit = { Fresco.getImagePipeline().evictFromCache(it) }
    val LIGHT: Typeface = Typeface.create("sans-serif-light", Typeface.NORMAL)
    val MEDIUM: Typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
  }
}

/** An Upcoming Shows ticket: a date stub, the tear line, and the artist, city and venue. */
internal class TicketCardView(context: Context, owner: HomeCardOwner) : HomeCardView(context, owner) {
  private val stub = LinearLayout(context)
  val day = line(26f, 1, LIGHT)
  val month = line(12f, 1).apply { letterSpacing = .08f }
  val weekday = line(13f, 1)
  val time = line(13f, 1, MEDIUM)
  private val more = line(13f, 1, MEDIUM)
  private val perforation = TicketPerforation(context)
  private val avatarGround = GradientDrawable().apply { shape = GradientDrawable.OVAL }
  val cover = Cover(context)
  val initial = line(18f, 1).apply { gravity = Gravity.CENTER }
  val title = line(16f, 2, MEDIUM).apply { setPadding(0, dp(8), 0, 0) }
  val city = line(13f, 2)
  val venue = line(13f, 2)
  private var stubWidth = -1

  init {
    orientation = HORIZONTAL
    gravity = Gravity.CENTER_VERTICAL
    background = backdrop
    stub.apply {
      orientation = VERTICAL
      gravity = Gravity.CENTER
      setPadding(dp(8), dp(12), dp(8), dp(12))
      addView(day)
      addView(month)
      addView(weekday)
      addView(time)
      addView(more)
    }
    addView(stub, LayoutParams(dp(78), LayoutParams.MATCH_PARENT))
    addView(perforation, LayoutParams(dp(16), LayoutParams.MATCH_PARENT).apply { setMargins(-dp(8), 0, -dp(8), 0) })
    val avatar = FrameLayout(context).apply {
      clipToOutline = true
      background = avatarGround
      addView(cover, FrameLayout.LayoutParams(dp(40), dp(40)))
      addView(initial, FrameLayout.LayoutParams(dp(40), dp(40)))
    }
    val body = LinearLayout(context).apply {
      orientation = VERTICAL
      setPadding(dp(16), dp(16), dp(16), dp(16))
      addView(avatar, LayoutParams(dp(40), dp(40)))
      addView(title)
      addView(city)
      addView(venue)
    }
    addView(body, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
  }

  override fun bindContent(card: HomeViewportCard, colors: HomeViewportColors) {
    val ticket = card.ticket ?: return
    backdrop.setColor(colors.fill)
    day.text = ticket.day
    day.setTextColor(colors.foreground)
    month.text = ticket.month.uppercase()
    month.setTextColor(colors.foreground)
    weekday.text = ticket.weekday
    weekday.setTextColor(colors.secondary)
    time.text = ticket.time.orEmpty()
    time.setTextColor(colors.foreground)
    time.visibility = if (ticket.time == null) GONE else VISIBLE
    more.text = ticket.more.orEmpty()
    more.setTextColor(colors.foreground)
    more.visibility = if (ticket.more == null) GONE else VISIBLE
    if (stubWidth != ticket.stubWidth) {
      stubWidth = ticket.stubWidth
      (stub.layoutParams as LayoutParams).width = dp(ticket.stubWidth)
      stub.requestLayout()
    }
    perforation.setGround(colors.background)
    avatarGround.setColor(colors.background)
    title.text = card.title
    title.setTextColor(colors.foreground)
    initial.text = card.title.take(1).uppercase()
    initial.setTextColor(colors.foreground)
    initial.visibility = if (card.artwork == null) VISIBLE else GONE
    cover.load(card.artwork, card.artworkRevision, dp(40).coerceAtLeast(1))
    cover.visibility = if (card.artwork == null) GONE else VISIBLE
    city.text = ticket.city
    city.setTextColor(colors.foreground)
    venue.text = ticket.venue
    venue.setTextColor(colors.secondary)
  }

  override fun unbindContent() = cover.clear()
}

/** A Magic Queue song: its square cover, title and artist, with a ring while it is checked. */
internal class SongCardView(context: Context, owner: HomeCardOwner) : HomeCardView(context, owner) {
  private val coverGround = GradientDrawable().apply { cornerRadius = 8 * density }
  private val cover = Cover(context).apply { clipToOutline = true; background = coverGround }
  val title = line(16f, 1).apply { setPadding(0, dp(8), 0, 0) }
  val detail = line(13f, 1)
  private var edge = -1

  init {
    orientation = VERTICAL
    backdrop.cornerRadius = 6 * density
    backdrop.setColor(Color.TRANSPARENT)
    addView(cover, LayoutParams(LayoutParams.MATCH_PARENT, dp(104)))
    addView(title)
    addView(detail)
  }

  override fun bindContent(card: HomeViewportCard, colors: HomeViewportColors) {
    if (edge != card.width) {
      edge = card.width
      (cover.layoutParams as LayoutParams).height = dp(card.width)
      cover.requestLayout()
    }
    coverGround.setColor(colors.fill)
    if (card.selected) backdrop.setStroke(dp(2), colors.accent) else backdrop.setStroke(0, Color.TRANSPARENT)
    foreground = if (card.selected) backdrop else null
    cover.load(card.artwork, card.artworkRevision, dp(card.width).coerceAtLeast(1))
    title.text = card.title
    title.setTextColor(colors.foreground)
    detail.text = card.detail
    detail.setTextColor(colors.secondary)
    detail.visibility = if (card.detail.isBlank()) GONE else VISIBLE
  }

  override fun unbindContent() = cover.clear()
}

/** The tear line: a notch cut from each edge and a dashed line, in the ground's tone. */
internal class TicketPerforation(context: Context) : View(context) {
  private val density = resources.displayMetrics.density
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = Color.BLACK
    strokeWidth = 2f * density
    pathEffect = DashPathEffect(floatArrayOf(2f * density, 4f * density), 0f)
  }
  private val notch = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.BLACK }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val x = width / 2f
    val radius = 8f * density
    canvas.drawCircle(x, 0f, radius, notch)
    canvas.drawCircle(x, height.toFloat(), radius, notch)
    canvas.drawLine(x, radius, x, height - radius, paint)
  }

  fun setGround(color: Int) {
    if (paint.color == color) return
    paint.color = color
    notch.color = color
    invalidate()
  }
}

