package expo.modules.wavenative.playlists

import android.app.Dialog
import android.content.Context
import android.content.res.Configuration
import android.graphics.Rect
import android.graphics.drawable.ColorDrawable
import android.view.View
import android.view.WindowInsets
import android.widget.FrameLayout
import java.lang.ref.WeakReference
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.FrameMetrics
import android.view.Gravity
import android.view.accessibility.AccessibilityNodeInfo
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.view.ViewGroup.LayoutParams
import android.view.Window
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.abs
import org.json.JSONObject

/** Perf-only row target. The UI thread owns the whole gesture and the visible dialog. */
class PlaylistReferenceView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onCommand by EventDispatcher()
  private val onTiming by EventDispatcher()
  private val handler = Handler(Looper.getMainLooper())
  private val hold = PlaylistHold()
  private val swipe = PlaylistSwipe()
  private var velocity: android.view.VelocityTracker? = null
  private var armed = false
  private var leftSwipe: PlaylistSwipeAction? = null
  private var rightSwipe: PlaylistSwipeAction? = null
  var onSlide: ((Float, PlaylistSwipeAction?, Boolean) -> Unit)? = null
  private val slop = ViewConfiguration.get(context).scaledTouchSlop
  private val host = PlaylistReferenceHost(maxRows = 1)
  private var version = 0L
  var commandSink: ((Map<String, Any>) -> Unit)? = null
  var timingSink: ((Map<String, Any>) -> Unit)? = null
  companion object {
    private var sequence = 0L
    fun nextGesture(): Long = ++sequence
    private var showing = WeakReference<Dialog>(null)
    private var recycled = WeakReference<LinearLayout>(null)
  }
  private var binding: JSONObject? = null
  private var dialog: Dialog? = null
  private var x = 0f
  private var y = 0f
  private val wake = Runnable { expire() }

  init {
    isClickable = true
    isLongClickable = true
    isFocusable = true
    setOnClickListener { send("open", ++sequence) }
    setOnLongClickListener { showMenu(SystemClock.uptimeMillis()); true }
  }

  fun bind(json: String?, swipeLeft: PlaylistSwipeAction? = null, swipeRight: PlaylistSwipeAction? = null) {
    cancelPendingInputEvents()
    isPressed = false
    leftSwipe = null
    rightSwipe = null
    clearGesture()
    dialog?.dismiss()
    dialog = null
    version++
    if (json == null) binding?.let {
      host.publish(PlaylistReferenceSnapshot(version, it.getString("scope"), emptyList()))
    }
    binding = null
    isEnabled = false
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    contentDescription = null
    if (json == null) return
    val data = JSONObject(json)
    val labels = data.getJSONObject("actions")
    if (!data.optBoolean("selecting")) {
      leftSwipe = swipeLeft
      rightSwipe = swipeRight
    }
    val row = PlaylistReferenceRow(data.getLong("id"), data.getString("title"),
      labels.keys().asSequence().toSet() + "open" +
        listOfNotNull(leftSwipe?.let { "left:" + it.action }, rightSwipe?.let { "right:" + it.action }))
    if (!host.publish(PlaylistReferenceSnapshot(version, data.getString("scope"), listOf(row)))) return
    binding = data
    isEnabled = data.optBoolean("enabled", true)
    isClickable = isEnabled
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
    isLongClickable = isEnabled && !data.optBoolean("selecting")
    contentDescription = data.getString("description")
  }

  override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
    super.onInitializeAccessibilityNodeInfo(info)
    info.isCheckable = false
    info.isChecked = false
    if (isEnabled && binding?.optBoolean("selecting") == true) {
      info.className = android.widget.CheckBox::class.java.name
      info.isCheckable = true
      info.isChecked = isSelected
    } else info.className = Button::class.java.name
    info.text = binding?.getString("title")
    leftSwipe?.let { info.addAction(AccessibilityNodeInfo.AccessibilityAction(android.R.id.button1, it.accessibilityLabel)) }
    rightSwipe?.let { info.addAction(AccessibilityNodeInfo.AccessibilityAction(android.R.id.button2, it.accessibilityLabel)) }
  }

  override fun performAccessibilityAction(action: Int, arguments: android.os.Bundle?): Boolean {
    when (action) {
      android.R.id.button1 -> leftSwipe?.let { send("left:" + it.action, nextGesture()); return true }
      android.R.id.button2 -> rightSwipe?.let { send("right:" + it.action, nextGesture()); return true }
    }
    return super.performAccessibilityAction(action, arguments)
  }

  private fun clearGesture() {
    swipe.cancel()
    velocity?.recycle()
    velocity = null
    armed = false
    onSlide?.invoke(0f, null, false)
    hold.cancel()
    handler.removeCallbacks(wake)
  }

  // Cancel a pending hold on rotation. A live sheet is laid out again by its window,
  // including new cutouts and navigation bars. Its labels come from the next binding.
  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    clearGesture()
  }

  override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
    super.onWindowFocusChanged(hasWindowFocus)
    if (!hasWindowFocus) clearGesture()
  }

  override fun onDetachedFromWindow() {
    clearGesture()
    dialog?.dismiss()
    super.onDetachedFromWindow()
  }

  override fun onTouchEvent(event: MotionEvent): Boolean {
    val data = binding ?: return false
    if (!isEnabled) return false
    if (data.optBoolean("selecting")) return super.onTouchEvent(event)
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        clearGesture()
        if (leftSwipe != null || rightSwipe != null) {
          swipe.start()
          velocity = android.view.VelocityTracker.obtain().also { it.addMovement(event) }
        }
        x = event.x
        y = event.y
        val delay = data.getLong("delay")
        hold.start(version, event.downTime, delay)
        handler.postAtTime(wake, event.downTime + delay)
      }
      MotionEvent.ACTION_MOVE -> {
        val dx = event.x - x
        val dy = event.y - y
        velocity?.addMovement(event)
        if (swipe.move(dx, dy, slop)) {
          hold.cancel()
          handler.removeCallbacks(wake)
          parent.requestDisallowInterceptTouchEvent(true)
          val action = if (dx < 0) leftSwipe else rightSwipe
          val ready = action != null && swipe.armed(dx, width) != null
          if (ready && !armed) performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK)
          armed = ready
          onSlide?.invoke(if (action == null) 0f else dx, action, ready)
        } else if (abs(dx) > slop || abs(dy) > slop) clearGesture()
      }
      MotionEvent.ACTION_CANCEL, MotionEvent.ACTION_POINTER_DOWN -> clearGesture()
      MotionEvent.ACTION_UP -> {
        handler.removeCallbacks(wake)
        val speed = velocity?.run {
          addMovement(event)
          computeCurrentVelocity(1000)
          xVelocity / resources.displayMetrics.density
        } ?: 0f
        val side = swipe.release(event.x - x, width, speed)
        val action = when (side) {
          "left" -> leftSwipe
          "right" -> rightSwipe
          else -> null
        }
        expire(event.eventTime)
        val tap = hold.release(version)
        clearGesture()
        if (action != null) send("$side:" + action.action, nextGesture())
        else if (tap) performClick()
      }
    }
    return true
  }

  private fun expire(now: Long = SystemClock.uptimeMillis()) {
    val expiry = hold.expire(version, now) ?: return
    clearGesture()
    if (isShown && hasWindowFocus()) showMenu(expiry)
  }

  private fun send(action: String, gesture: Long) {
    val data = binding ?: return
    if (!isEnabled || !isAttachedToWindow || !isShown) return
    val command = host.intent(version, data.getLong("id"), action, gesture.toString()) ?: return
    val payload = mapOf("action" to command.action, "gesture" to gesture.toDouble(),
      "binding" to data.getString("key"), "atMs" to System.nanoTime() / 1e6)
    commandSink?.invoke(payload) ?: onCommand(payload)
  }

  private fun showMenu(expiry: Long) {
    val data = binding ?: return
    val activity = appContext.currentActivity ?: return
    if (data.optBoolean("selecting") || activity.isFinishing || activity.isDestroyed || dialog != null) return
    val gesture = ++sequence
    val expected = version
    val anchor = Rect()
    if (!isAttachedToWindow || !hasWindowFocus() || !getLocalVisibleRect(anchor) || anchor.isEmpty) return
    fun phase(name: String) {
      if (timingSink == null) onTiming(mapOf("phase" to name, "gesture" to gesture.toDouble(),
        "binding" to data.getString("key"), "atMs" to System.nanoTime() / 1e6))
    }
    phase("open")
    val restoreAccessibility = isAccessibilityFocused
    val restoreKeyboard = isFocused
    showing.get()?.dismiss()
    val sheet = Dialog(activity)
    sheet.requestWindowFeature(Window.FEATURE_NO_TITLE)
    val density = resources.displayMetrics.density
    val pad = (16 * density).toInt()
    val ink = data.getInt("ink")
    val list = recycled.get()?.takeIf { it.context === activity && it.parent == null } ?: LinearLayout(activity).apply {
      orientation = LinearLayout.VERTICAL
    }
    list.setPadding(pad, pad, pad, pad)
    list.importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    recycled.clear()
    (list.getChildAt(0) as? TextView ?: TextView(activity).also { list.addView(it) }).apply {
      text = data.getString("title")
      textSize = 20f
      maxLines = 2
      ellipsize = android.text.TextUtils.TruncateAt.END
      isAccessibilityHeading = true
      setTextColor(ink)
      setPadding(pad, pad, pad, pad)
    }
    var index = 1
    var interactive = false
    val destructive = data.optJSONArray("destructive")
    val danger = data.optInt("danger", ink)
    val actions = data.getJSONObject("actions")
    var committed = false
    val visible = Rect()
    fun visibleAction(row: View): Boolean =
      row.isShown && row.getGlobalVisibleRect(visible) && visible.width() > 0 && visible.height() > 0
    for (key in actions.keys()) {
      val row = list.getChildAt(index++) as? Button ?: Button(activity).also {
        list.addView(it, LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
      }
      row.apply {
        isEnabled = false
        isFocusable = true
        textSize = 17f
        text = actions.getString(key)
        isAllCaps = false
        minHeight = (48 * density).toInt()
        val deleting = destructive != null && (0 until destructive.length()).any { destructive.getString(it) == key }
        setTextColor(if (deleting) danger else ink)
        setBackgroundColor(Color.TRANSPARENT)
        gravity = Gravity.CENTER_VERTICAL or Gravity.START
        setPadding(pad, 0, pad, 0)
        setOnClickListener {
          if (interactive && dialog === sheet && version == expected && sheet.isShowing &&
            visibleAction(this) && hasWindowFocus() && this@PlaylistReferenceView.isAttachedToWindow) {
            committed = key != "cancel"
            interactive = false
            sheet.dismiss()
            if (committed) send(key, gesture)
          }
        }
      }
    }
    if (list.childCount > index) list.removeViews(index, list.childCount - index)
    val window = sheet.window ?: return
    @Suppress("DEPRECATION")
    window.setDecorFitsSystemWindows(false)
    window.setWindowAnimations(0)
    window.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
    val scroll = ScrollView(activity).apply {
      background = GradientDrawable().apply {
        setColor(data.getInt("surface"))
        cornerRadius = 24 * density
      }
      clipToOutline = true
      addView(list)
      isClickable = true
    }
    // Wave's single-item menu is always a bottom sheet, even for a clipped tile.
    // The dialog owns Back (including predictive Back) and blocks the underlying route.
    val veil = FrameLayout(activity).apply {
      setOnClickListener { sheet.cancel() }
      importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
      setOnApplyWindowInsetsListener { view, insets ->
        val bars = insets.getInsets(WindowInsets.Type.systemBars() or
          WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
        view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
        WindowInsets.CONSUMED
      }
      addView(scroll, FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
    }
    sheet.setContentView(veil)
    sheet.setCancelable(true)
    val first = list.getChildAt(1) ?: return
    fun updateVisibility() {
      for (i in 1 until list.childCount) {
        val row = list.getChildAt(i)
        val enabled = interactive && visibleAction(row)
        row.isEnabled = enabled
        row.importantForAccessibility = if (enabled) IMPORTANT_FOR_ACCESSIBILITY_YES else IMPORTANT_FOR_ACCESSIBILITY_NO
      }
    }
    scroll.setOnScrollChangeListener { _, _, _, _, _ -> updateVisibility() }
    scroll.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> updateVisibility() }
    var ready = 0.0
    var reported = false
    lateinit var timeout: Runnable
    var listener: Window.OnFrameMetricsAvailableListener? = null
    fun report(draw: Double?) {
      if (reported) return
      reported = true
      handler.removeCallbacks(timeout)
      listener?.let { window.removeOnFrameMetricsAvailableListener(it) }
      val event = mutableMapOf<String, Any>("inputMs" to expiry.toDouble(), "readyMs" to ready,
        "gesture" to gesture.toDouble(), "binding" to data.getString("key"))
      if (draw != null) event["drawMs"] = draw
      timingSink?.invoke(event) ?: onTiming(event)
    }
    timeout = Runnable {
      if (!interactive && dialog === sheet) sheet.dismiss()
      report(null)
    }
    sheet.setOnDismissListener {
      interactive = false
      phase("dismiss")
      if (dialog === sheet) dialog = null
      if (showing.get() === sheet) {
        showing.clear()
        if (!committed && version == expected && isShown && isAttachedToWindow) {
          if (restoreKeyboard) requestFocus()
          if (restoreAccessibility) performAccessibilityAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS, null)
        }
      }
      for (i in 1 until list.childCount) {
        list.getChildAt(i).apply {
          cancelPendingInputEvents()
          clearFocus()
          setOnClickListener(null)
          isEnabled = false
        }
      }
      scroll.removeView(list)
      recycled = WeakReference(list)
      report(null)
    }
    dialog = sheet
    showing = WeakReference(sheet)
    scroll.viewTreeObserver.addOnPreDrawListener(object : android.view.ViewTreeObserver.OnPreDrawListener {
      override fun onPreDraw(): Boolean {
        scroll.viewTreeObserver.removeOnPreDrawListener(this)
        if (dialog !== sheet || version != expected || !scroll.isShown || scroll.height <= 0) return true
        // Even in a short landscape window at maximum font scale an action must be reachable.
        if (first.bottom > scroll.height) scroll.scrollTo(0, first.top)
        if (!visibleAction(first)) return true
        interactive = true
        list.importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_AUTO
        updateVisibility()
        first.requestFocusFromTouch()
        if (restoreAccessibility) first.performAccessibilityAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS, null)
        ready = System.nanoTime() / 1e6
        if (first.isFocused || first.isAccessibilityFocused) phase("focus")
        return true
      }
    })
    // Register on this dialog's window before the first traversal. A dropped callback
    // leaves the attempt unverified instead of assigning a subsequent frame to it.
    try {
      sheet.show()
    } catch (_: android.view.WindowManager.BadTokenException) {
      dialog = null
      showing.clear()
      report(null)
      return
    }
    window.setLayout(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
    val metrics = Window.OnFrameMetricsAvailableListener { _, frame, dropped ->
      val start = frame.getMetric(FrameMetrics.INTENDED_VSYNC_TIMESTAMP)
      val elapsed = frame.getMetric(FrameMetrics.TOTAL_DURATION)
      val end = (start + elapsed) / 1e6
      if (ready > 0) report(end.takeIf { dropped == 0 && elapsed > 0 && end >= ready })
      else {
        sheet.dismiss()
        report(null)
      }
    }
    runCatching { window.addOnFrameMetricsAvailableListener(metrics, handler) }
      .onSuccess { listener = metrics }
    handler.postDelayed(timeout, 1000)
  }
}
