package expo.modules.wavenative.menu

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.text.TextUtils
import android.view.FrameMetrics
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams
import android.view.ViewTreeObserver
import android.view.Window
import android.view.WindowInsets
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import com.facebook.react.common.assets.ReactFontManager
import expo.modules.wavenative.NativeGestures
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * One long-press menu to open: Core's [plan] for the item [origin] stands for, drawn with
 * [theme]. [current] answers the plan the item has now: a tap on another revision is refused.
 * [onAction] runs on the UI thread with the accepted tap; it is the caller's to hand the action
 * to JavaScript (whose existing flows ask for confirmation or further input where Core says so).
 */
class NativeMenuRequest(
  val origin: View,
  val plan: NativeMenuPlan,
  val theme: NativeMenuTheme = NativeMenuTheme.DEFAULT,
  val gesture: Long = NativeGestures.next(),
  val current: () -> NativeMenuPlan? = { plan },
  val onAction: (NativeMenuCommand) -> Unit,
  val onTiming: ((NativeMenuTiming) -> Unit)? = null,
  /** After the sheet closed: [committed] when an action ran, false when cancelled or superseded. */
  val onDismiss: ((committed: Boolean) -> Unit)? = null,
)

/**
 * The entry point every native long-press target calls on the UI thread: native Playlists rows,
 * Home cards, Library entries and song targets. One [NativeMenuHost] per Activity, found through
 * the Activity's content view, so it lives and dies with the window and never leaks it.
 */
object NativeMenus {
  /** Kept for callers not yet moved; every native gesture is numbered by [NativeGestures]. */
  @Deprecated("Every native gesture is numbered by NativeGestures", ReplaceWith("NativeGestures.next()", "expo.modules.wavenative.NativeGestures"))
  fun nextGesture(): Long = NativeGestures.next()

  /** How the host resolves the app's typeface, once per host (React Native's Inter). */
  var typeface: (Context) -> Typeface = { context ->
    runCatching { ReactFontManager.getInstance().getTypeface("Inter", Typeface.NORMAL, context.assets) }
      .getOrNull() ?: Typeface.DEFAULT
  }

  /** [activity]'s one host, attached to its content root the first time. */
  fun host(activity: Activity): NativeMenuHost {
    val content = activity.findViewById<ViewGroup>(android.R.id.content)
    for (i in 0 until content.childCount) (content.getChildAt(i) as? NativeMenuHost.Overlay)?.let { return it.host }
    return NativeMenuHost(activity, content)
  }

  /** The host of the window [view] is in, if it is an Activity's. */
  fun hostOf(view: View): NativeMenuHost? = hostOf(view, null)

  /**
   * The host of the window [view] is in, else [fallback]'s: React Native's views may wrap a
   * context that leads to no Activity, so their targets pass the app's current one.
   */
  fun hostOf(view: View, fallback: Activity?): NativeMenuHost? =
    (activityOf(view.context) ?: fallback)?.takeUnless { it.isFinishing || it.isDestroyed }?.let(::host)

  /** Opens [request]'s menu in its origin's window. False when it can't open (see [NativeMenuHost.show]). */
  fun show(request: NativeMenuRequest): Boolean = hostOf(request.origin)?.show(request) ?: false

  private tailrec fun activityOf(context: Context?): Activity? = when (context) {
    is Activity -> context
    is ContextWrapper -> activityOf(context.baseContext)
    else -> null
  }
}

/**
 * The Activity window's one menu: a bottom sheet over a veil, attached to the content root once
 * and kept there hidden between holds, so a hold creates no `Dialog` window and no surface. Its
 * rows come from a bounded pool ([NativeMenuPlan.MAX_ROWS]) reused across plans; colours are
 * resolved integers cached per theme, and the typeface is resolved once. While it shows, it owns
 * Back (through the dispatcher, so predictive Back too), isolates touches from the app beneath,
 * and hides the rest of the window from TalkBack; cancelling restores focus to the origin.
 */
class NativeMenuHost internal constructor(private val activity: Activity, private val content: ViewGroup) {
  /** The host's view: its veil. Holds the host, so the window owns its lifetime. */
  inner class Overlay : FrameLayout(activity) {
    val host get() = this@NativeMenuHost

    // The veil swallows every touch that misses the sheet: nothing beneath it sees one.
    override fun onTouchEvent(event: MotionEvent): Boolean {
      if (event.actionMasked == MotionEvent.ACTION_UP && request != null && interactive) cancel()
      return true
    }

    // The window took the veil away (the Activity's content replaced): no menu outlives it.
    override fun onDetachedFromWindow() {
      close(committed = false, restore = false)
      super.onDetachedFromWindow()
    }
  }

  private val density = activity.resources.displayMetrics.density
  private val handler = Handler(Looper.getMainLooper())
  private val typeface by lazy { NativeMenus.typeface(activity) }
  private val overlay = Overlay()
  private val hairline = GradientDrawable()
  private val sheetBackground = GradientDrawable()
  private val list = LinearLayout(activity).apply {
    orientation = LinearLayout.VERTICAL
    val pad = dp(16)
    setPadding(pad, pad, pad, pad)
    dividerDrawable = hairline
    showDividers = LinearLayout.SHOW_DIVIDER_MIDDLE
  }
  private val heading = TextView(activity).apply {
    textSize = 20f
    maxLines = 2
    ellipsize = TextUtils.TruncateAt.END
    isAccessibilityHeading = true
    setPadding(dp(16), dp(16), dp(16), dp(16))
  }
  private val sheet = object : ScrollView(activity) {
    // Touches on the sheet stay on it, even where no row is.
    override fun onTouchEvent(event: MotionEvent): Boolean { super.onTouchEvent(event); return true }
  }
  private val pool = ArrayList<TextView>(NativeMenuPlan.MAX_ROWS)
  private var theme: NativeMenuTheme? = null
  private var request: NativeMenuRequest? = null
  private var plan: NativeMenuPlan? = null
  private var interactive = false
  private var restoreKeyboard = false
  private var restoreAccessibility = false
  private val hidden = ArrayList<Triple<View, Int, Int>>()
  private val ran = LinkedHashSet<Long>()
  private var ready = 0.0
  private var reported = true
  private var frames: Window.OnFrameMetricsAvailableListener? = null
  /** The menu's origin leaving its window closes the menu: its row is gone. */
  private val originGone = object : View.OnAttachStateChangeListener {
    override fun onViewAttachedToWindow(view: View) = Unit
    override fun onViewDetachedFromWindow(view: View) {
      if (request?.origin === view) close(committed = false, restore = false)
    }
  }
  private val back = object : OnBackPressedCallback(false) {
    override fun handleOnBackPressed() = cancel()
  }
  private var arming: ViewTreeObserver.OnGlobalLayoutListener? = null

  init {
    hairline.setSize(0, max(1, (density / 2).roundToInt()))
    sheetBackground.cornerRadii = FloatArray(8) { if (it < 4) 24 * density else 0f }
    list.addView(heading, LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
    sheet.apply {
      background = sheetBackground
      clipToOutline = true
      isClickable = true
      isFillViewport = false
      addView(list, LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
      setOnScrollChangeListener { _, _, _, _, _ -> updateRows() }
      addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> updateRows() }
    }
    overlay.apply {
      visibility = View.GONE
      isClickable = true
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
      setOnApplyWindowInsetsListener { _, insets -> pad(insets); insets }
      addView(sheet, FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
    }
    content.addView(overlay, LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
  }

  /** Whether a menu shows. */
  val isShowing: Boolean get() = request != null

  /** The plan showing, if any. */
  val showing: NativeMenuPlan? get() = plan

  /** The host's root view, over the app's content while a menu shows. */
  val view: View get() = overlay

  /** Rows the pool holds: at most [NativeMenuPlan.MAX_ROWS], however many menus opened. */
  val pooledRows: Int get() = pool.size

  /** The row drawn for [action] in the menu showing, for tests and TalkBack checks. */
  fun rowFor(action: String): View? = plan?.rows?.indexOfFirst { it.action == action }?.takeIf { it >= 0 }?.let(pool::get)

  /**
   * Opens [request]'s menu on the UI thread, replacing one already showing (superseded, so its
   * origin gets no focus back). False when it can't: off the UI thread, an invalid or empty
   * plan, a gesture that already ran an action, a detached origin or a finishing Activity.
   *
   * However long the sheet takes to lay out, the menu stays and becomes actionable once it has.
   * It closes on its own only when it has nothing left to stand for: its origin or its veil left
   * the window, or a finished layout left the sheet no room, so the veil never outlives it.
   */
  fun show(request: NativeMenuRequest): Boolean {
    if (Looper.myLooper() != Looper.getMainLooper()) return false
    val plan = request.plan
    if (!plan.valid || plan.rows.isEmpty() || request.gesture in ran) return false
    if (activity.isFinishing || activity.isDestroyed || !request.origin.isAttachedToWindow) return false
    if (this.request != null) close(committed = false, restore = false)
    // Moved before the request is set: the veil's own detach closes the menu it holds.
    if (overlay.parent !== content) {
      (overlay.parent as? ViewGroup)?.removeView(overlay)
      content.addView(overlay, LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
    } else if (content.indexOfChild(overlay) != content.childCount - 1) overlay.bringToFront()
    restoreKeyboard = request.origin.isFocused
    restoreAccessibility = request.origin.isAccessibilityFocused
    applyTheme(request.theme)
    bind(plan)
    this.request = request
    interactive = false
    request.origin.addOnAttachStateChangeListener(originGone)
    phase("open")
    trap()
    overlay.rootWindowInsets?.let(::pad)
    overlay.visibility = View.VISIBLE
    overlay.accessibilityPaneTitle = plan.title
    overlay.requestApplyInsets()
    sheet.scrollTo(0, 0)
    (activity as? ComponentActivity)?.onBackPressedDispatcher?.let {
      // Last added runs first: the menu's Back comes before every screen's.
      back.remove()
      back.isEnabled = true
      it.addCallback(back)
    }
    arm(request)
    watchFrames(request)
    return true
  }

  /**
   * A newer plan for the item showing (its row republished while the menu was open): the rows
   * are drawn again in place, keeping the sheet open and actionable. False for another item or
   * an older revision.
   */
  fun update(next: NativeMenuPlan): Boolean {
    val shown = plan ?: return false
    if (next.item != shown.item || next.revision <= shown.revision || !next.valid || next.rows.isEmpty()) return false
    bind(next)
    updateRows()
    return true
  }

  /**
   * Keeps a menu open from [origin] on its item's plan now, [next]: a newer revision of the same
   * item is drawn in place, an older one changes nothing, and no plan, another item's or one it
   * can't draw closes it. A menu from another origin is left alone. True while a menu from
   * [origin] still shows.
   */
  fun follow(origin: View, next: NativeMenuPlan?): Boolean {
    val current = request ?: return false
    if (current.origin !== origin) return false
    val shown = plan ?: return false
    val keeps = next != null && next.item == shown.item && (next.revision <= shown.revision || update(next))
    if (!keeps) close(committed = false, restore = false)
    return keeps
  }

  /** The person closed the menu (the veil, Back): focus goes back to the row it came from. */
  fun cancel() = close(committed = false, restore = true)

  /** Closes the menu without an action, if it came from [origin] (any, when null). */
  fun dismiss(origin: View? = null) {
    val current = request ?: return
    if (origin == null || current.origin === origin) close(committed = false, restore = false)
  }

  private fun dp(value: Int) = (value * density).roundToInt()

  private fun applyTheme(next: NativeMenuTheme) {
    if (theme == next) return
    theme = next
    sheetBackground.setColor(next.surface)
    hairline.setColor(next.hairline)
    heading.setTextColor(next.ink)
    // The React sheet's veil: the scrim colour at 55 %.
    overlay.setBackgroundColor(Color.argb((0.55f * 255).roundToInt(), Color.red(next.scrim),
      Color.green(next.scrim), Color.blue(next.scrim)))
    plan?.let(::bind)
  }

  private fun row(index: Int): TextView {
    if (index < pool.size) return pool[index]
    val row = object : TextView(activity) {
      override fun getAccessibilityClassName(): CharSequence = Button::class.java.name
    }.apply {
      textSize = 16f
      typeface = this@NativeMenuHost.typeface
      minHeight = dp(48)
      gravity = Gravity.CENTER_VERTICAL or Gravity.START
      setPadding(dp(16), dp(4), dp(16), dp(4))
      isClickable = true
      isFocusable = false
      isEnabled = false
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
      setOnClickListener { tap(index) }
    }
    pool += row
    list.addView(row, LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
    return row
  }

  private fun bind(next: NativeMenuPlan) {
    plan = next
    val colors = theme ?: NativeMenuTheme.DEFAULT
    heading.typeface = typeface
    heading.text = next.title
    next.rows.forEachIndexed { index, action ->
      row(index).apply {
        text = action.label
        setTextColor(if (action.destructive) colors.danger else colors.ink)
        alpha = if (action.enabled) 1f else 0.4f
        visibility = View.VISIBLE
      }
    }
    for (index in next.rows.size until pool.size) pool[index].apply {
      visibility = View.GONE
      isEnabled = false
      isFocusable = false
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    }
  }

  /** Only rows on screen, enabled by the plan, after the sheet is laid out, take focus or taps. */
  private fun updateRows() {
    val shown = plan ?: return
    val top = sheet.scrollY
    val bottom = top + sheet.height - sheet.paddingTop - sheet.paddingBottom
    shown.rows.forEachIndexed { index, action ->
      val row = pool[index]
      val visible = sheet.height > 0 && row.height > 0 && row.bottom > top && row.top < bottom
      val enabled = interactive && action.enabled && visible
      row.isEnabled = enabled
      row.isFocusable = enabled
      row.importantForAccessibility = if (enabled) View.IMPORTANT_FOR_ACCESSIBILITY_YES
        else View.IMPORTANT_FOR_ACCESSIBILITY_NO
    }
  }

  private fun arm(request: NativeMenuRequest) {
    arming?.let { sheet.viewTreeObserver.removeOnGlobalLayoutListener(it) }
    val listener = object : ViewTreeObserver.OnGlobalLayoutListener {
      override fun onGlobalLayout() {
        if (this@NativeMenuHost.request !== request) return detach()
        val shown = plan ?: return detach()
        if (sheet.height <= 0) {
          // Laid out, nothing pending, and still no room for the sheet: a veil with nothing on it
          // would only swallow touches, so the menu closes. Not laid out yet: it keeps waiting.
          if (overlay.isShown && overlay.isLaidOut && !overlay.isLayoutRequested) {
            detach()
            close(committed = false, restore = false)
          }
          return
        }
        detach()
        // Even in a short landscape window at the largest font scale an action is reachable.
        val first = shown.rows.indexOfFirst { it.enabled }.takeIf { it >= 0 }?.let(pool::get)
        if (first != null && first.bottom > sheet.scrollY + sheet.height) sheet.scrollTo(0, first.top)
        interactive = true
        updateRows()
        if (first != null && first.isEnabled) {
          first.isFocusableInTouchMode = true
          first.requestFocus()
          first.isFocusableInTouchMode = false
          if (restoreAccessibility) first.performAccessibilityAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS, null)
          ready = System.nanoTime() / 1e6
          phase("focus")
        }
      }

      fun detach() {
        sheet.viewTreeObserver.removeOnGlobalLayoutListener(this)
        if (arming === this) arming = null
      }
    }
    arming = listener
    sheet.viewTreeObserver.addOnGlobalLayoutListener(listener)
  }

  private fun tap(index: Int) {
    val current = request ?: return
    val shown = plan ?: return
    val action = shown.rows.getOrNull(index) ?: return
    // A second tap while the first closes the sheet, a hidden row or a waiting one: nothing.
    if (!interactive || !action.enabled || !pool[index].isEnabled) return
    val now = current.current()
    if (now == null || now.item != shown.item) return dismiss()
    if (now.revision != shown.revision) {
      // Superseded while open: draw the newer plan and let the person choose again.
      if (!update(now)) dismiss()
      return
    }
    if (!ran.add(current.gesture)) return
    while (ran.size > 64) ran.remove(ran.first())
    close(committed = true, restore = false)
    current.onAction(NativeMenuCommand(shown.item, shown.revision, action.action, current.gesture))
  }

  private fun close(committed: Boolean, restore: Boolean) {
    val current = request ?: return
    request = null
    plan = null
    interactive = false
    current.origin.removeOnAttachStateChangeListener(originGone)
    arming?.let { sheet.viewTreeObserver.removeOnGlobalLayoutListener(it) }
    arming = null
    back.remove()
    back.isEnabled = false
    for (row in pool) {
      row.cancelPendingInputEvents()
      row.clearFocus()
      row.isEnabled = false
      row.isFocusable = false
      row.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    }
    overlay.visibility = View.GONE
    untrap()
    phase("dismiss", current)
    report(null, current)
    val origin = current.origin
    if (restore && origin.isAttachedToWindow && origin.isShown) {
      if (restoreKeyboard) origin.requestFocus()
      if (restoreAccessibility) origin.performAccessibilityAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS, null)
    }
    current.onDismiss?.invoke(committed)
  }

  /** TalkBack and keyboard focus stay in the menu: the rest of the window is hidden from both. */
  private fun trap() {
    if (hidden.isNotEmpty()) return
    for (i in 0 until content.childCount) {
      val child = content.getChildAt(i)
      if (child === overlay) continue
      hidden += Triple(child, child.importantForAccessibility, (child as? ViewGroup)?.descendantFocusability ?: -1)
      child.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
      (child as? ViewGroup)?.descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
    }
  }

  private fun untrap() {
    for ((child, important, focusability) in hidden) {
      child.importantForAccessibility = important
      if (focusability >= 0) (child as? ViewGroup)?.descendantFocusability = focusability
    }
    hidden.clear()
  }

  private fun pad(insets: WindowInsets) {
    val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
    overlay.setPadding(bars.left, bars.top, bars.right, bars.bottom)
  }

  private fun phase(name: String, current: NativeMenuRequest? = request) {
    val r = current ?: return
    r.onTiming?.invoke(NativeMenuTiming.Phase(r.gesture, name, System.nanoTime() / 1e6))
  }

  /**
   * Perf telemetry only (a request with [NativeMenuRequest.onTiming]): watches frames for the one
   * that drew the actionable sheet. The listener goes at that frame or when the menu closes.
   */
  private fun watchFrames(request: NativeMenuRequest) {
    frames?.let { listener -> runCatching { activity.window.removeOnFrameMetricsAvailableListener(listener) } }
    frames = null
    ready = 0.0
    reported = request.onTiming == null
    if (reported) return
    val listener = Window.OnFrameMetricsAvailableListener { _, frame, dropped ->
      if (ready <= 0 || this.request !== request) return@OnFrameMetricsAvailableListener
      val start = frame.getMetric(FrameMetrics.INTENDED_VSYNC_TIMESTAMP)
      val elapsed = frame.getMetric(FrameMetrics.TOTAL_DURATION)
      val end = (start + elapsed) / 1e6
      if (end >= ready) report(end.takeIf { dropped == 0 && elapsed > 0 }, request)
    }
    runCatching { activity.window.addOnFrameMetricsAvailableListener(listener, handler) }.onSuccess { frames = listener }
  }

  private fun report(draw: Double?, current: NativeMenuRequest? = request) {
    if (reported) return
    reported = true
    frames?.let { listener -> runCatching { activity.window.removeOnFrameMetricsAvailableListener(listener) } }
    frames = null
    val r = current ?: return
    r.onTiming?.invoke(NativeMenuTiming.Presented(r.gesture, ready, draw))
  }
}
