package expo.modules.wavenative.playlists

import android.content.Context
import android.content.res.Configuration
import android.graphics.Rect
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.accessibility.AccessibilityNodeInfo
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.widget.Button
import expo.modules.kotlin.AppContext
import expo.modules.wavenative.menu.NativeMenuCommand
import expo.modules.wavenative.menu.NativeMenuHost
import expo.modules.wavenative.menu.NativeMenuPlan
import expo.modules.wavenative.menu.NativeMenuRequest
import expo.modules.wavenative.menu.NativeMenuRow
import expo.modules.wavenative.menu.NativeMenuTheme
import expo.modules.wavenative.menu.NativeMenuTiming
import expo.modules.wavenative.menu.NativeMenus
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.abs
import org.json.JSONObject

/**
 * Perf-only row target. The UI thread owns the whole gesture, and its hold opens the Activity's
 * one native menu ([NativeMenuHost]) with the row's published Core plan: no `Dialog`, no JS first.
 */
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
    /** The process-wide gesture sequence, shared with the menu host. */
    fun nextGesture(): Long = NativeMenus.nextGesture()
  }
  private var binding: JSONObject? = null
  private var plan: NativeMenuPlan? = null
  private var theme = NativeMenuTheme.DEFAULT
  private var x = 0f
  private var y = 0f
  private val wake = Runnable { expire() }

  init {
    isClickable = true
    isLongClickable = true
    isFocusable = true
    setOnClickListener { send("open", nextGesture()) }
    setOnLongClickListener { showMenu(SystemClock.uptimeMillis()); true }
  }

  fun bind(json: String?, swipeLeft: PlaylistSwipeAction? = null, swipeRight: PlaylistSwipeAction? = null) {
    cancelPendingInputEvents()
    isPressed = false
    leftSwipe = null
    rightSwipe = null
    clearGesture()
    version++
    if (json == null) binding?.let {
      host.publish(PlaylistReferenceSnapshot(version, it.getString("scope"), emptyList()))
    }
    binding = null
    plan = null
    isEnabled = false
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    contentDescription = null
    val data = json?.let(::JSONObject)
    val next = data?.let(::planOf)
    // A menu open from this row follows the row's newer plan; any other rebinding closes it.
    menus()?.let { menus ->
      val open = menus.showing
      if (next == null || open == null || open.item != next.item) menus.dismiss(this)
      else if (next.revision > open.revision) menus.update(next)
    }
    if (data == null || next == null) return
    theme = data.optJSONObject("theme")?.let(NativeMenuTheme::fromJson) ?: legacyTheme(data)
    if (!data.optBoolean("selecting")) {
      leftSwipe = swipeLeft
      rightSwipe = swipeRight
    }
    val row = PlaylistReferenceRow(data.getLong("id"), data.getString("title"),
      next.rows.map { it.action }.toSet() + "open" +
        listOfNotNull(leftSwipe?.let { "left:" + it.action }, rightSwipe?.let { "right:" + it.action }))
    if (!host.publish(PlaylistReferenceSnapshot(version, data.getString("scope"), listOf(row)))) return
    binding = data
    plan = next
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
    menus()?.dismiss(this)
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

  private fun send(action: String, gesture: Long, menu: NativeMenuCommand? = null) {
    val data = binding ?: return
    if (!isEnabled || !isAttachedToWindow || !isShown) return
    val command = host.intent(version, data.getLong("id"), action, gesture.toString()) ?: return
    val payload = mutableMapOf<String, Any>("action" to command.action, "gesture" to gesture.toDouble(),
      "binding" to data.getString("key"), "atMs" to System.nanoTime() / 1e6)
    if (menu != null) {
      payload["item"] = menu.item
      payload["revision"] = menu.revision.toDouble()
    }
    commandSink?.invoke(payload) ?: onCommand(payload)
  }

  private fun showMenu(expiry: Long) {
    val data = binding ?: return
    val shown = plan ?: return
    if (data.optBoolean("selecting")) return
    val anchor = Rect()
    if (!isAttachedToWindow || !hasWindowFocus() || !getLocalVisibleRect(anchor) || anchor.isEmpty) return
    val menus = menus() ?: return
    val key = data.getString("key")
    val timing = { event: Map<String, Any> -> timingSink?.invoke(event) ?: onTiming(event) }
    menus.show(NativeMenuRequest(
      origin = this,
      plan = shown,
      theme = theme,
      current = { plan },
      onAction = { command -> send(command.action, command.gesture, command) },
      onTiming = { event ->
        when (event) {
          is NativeMenuTiming.Phase -> if (timingSink == null) onTiming(mapOf("phase" to event.name,
            "gesture" to event.gesture.toDouble(), "binding" to key, "atMs" to event.atMs))
          is NativeMenuTiming.Presented -> timing(mutableMapOf<String, Any>("inputMs" to expiry.toDouble(),
            "readyMs" to event.readyMs, "gesture" to event.gesture.toDouble(), "binding" to key)
            .apply { event.drawMs?.let { put("drawMs", it) } })
        }
      },
    ))
  }

  /** The Activity window's one menu host (React Native's views may wrap their Activity's context). */
  private fun menus(): NativeMenuHost? = NativeMenus.hostOf(this)
    ?: appContext.currentActivity?.takeUnless { it.isFinishing || it.isDestroyed }?.let(NativeMenus::host)

  /** Core's plan from the descriptor, or (the Playlists viewport until #2252) one built from its action labels. */
  private fun planOf(data: JSONObject): NativeMenuPlan? {
    data.optJSONObject("plan")?.let { return NativeMenuPlan.fromJson(it) }
    val labels = data.optJSONObject("actions") ?: return null
    val destructive = data.optJSONArray("destructive")?.let { list -> (0 until list.length()).map(list::getString).toSet() } ?: emptySet()
    // The host has no Cancel row: the veil and Back close it.
    val rows = labels.keys().asSequence().filter { it != "cancel" }
      .map { NativeMenuRow(it, labels.getString(it), it in destructive) }.toList()
    return NativeMenuPlan(data.getString("key"), version, data.getString("title"), rows).takeIf { it.valid }
  }

  private fun legacyTheme(data: JSONObject): NativeMenuTheme {
    val ink = data.optInt("ink", NativeMenuTheme.DEFAULT.ink)
    return NativeMenuTheme.DEFAULT.copy(surface = data.optInt("surface", NativeMenuTheme.DEFAULT.surface),
      ink = ink, danger = data.optInt("danger", ink))
  }
}
