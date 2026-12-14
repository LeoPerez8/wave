package expo.modules.wavenative.playlists

import android.app.Dialog
import android.content.Context
import android.graphics.Rect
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
import android.view.accessibility.AccessibilityEvent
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

  fun bind(json: String?) {
    clearGesture()
    dialog?.dismiss()
    binding = null
    contentDescription = null
    if (json == null) return
    val data = JSONObject(json)
    val labels = data.getJSONObject("actions")
    val row = PlaylistReferenceRow(data.getLong("id"), data.getString("title"),
      labels.keys().asSequence().toSet() + "open")
    if (!host.publish(PlaylistReferenceSnapshot(++version, data.getString("scope"), listOf(row)))) return
    binding = data
    isLongClickable = !data.optBoolean("selecting")
    contentDescription = data.getString("description")
  }

  override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
    super.onInitializeAccessibilityNodeInfo(info)
    if (binding?.optBoolean("selecting") == true) {
      info.className = android.widget.CheckBox::class.java.name
      info.isCheckable = true
      info.isChecked = isSelected
    } else info.className = Button::class.java.name
    info.text = binding?.getString("title")
  }

  private fun clearGesture() {
    hold.cancel()
    handler.removeCallbacks(wake)
  }

  override fun onDetachedFromWindow() {
    clearGesture()
    dialog?.dismiss()
    super.onDetachedFromWindow()
  }

  override fun onTouchEvent(event: MotionEvent): Boolean {
    val data = binding ?: return false
    if (data.optBoolean("selecting")) return super.onTouchEvent(event)
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        clearGesture()
        x = event.x
        y = event.y
        val delay = data.getLong("delay")
        hold.start(version, event.downTime, delay)
        handler.postAtTime(wake, event.downTime + delay)
      }
      MotionEvent.ACTION_MOVE -> if (abs(event.x - x) > slop || abs(event.y - y) > slop) clearGesture()
      MotionEvent.ACTION_CANCEL, MotionEvent.ACTION_POINTER_DOWN -> clearGesture()
      MotionEvent.ACTION_UP -> {
        handler.removeCallbacks(wake)
        expire()
        if (hold.release(version)) performClick()
      }
    }
    return true
  }

  private fun expire() {
    val expiry = hold.expire(version, SystemClock.uptimeMillis()) ?: return
    if (isShown && hasWindowFocus()) showMenu(expiry)
  }

  private fun send(action: String, gesture: Long) {
    val data = binding ?: return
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
    if (!getGlobalVisibleRect(anchor) || anchor.isEmpty) return
    showing.get()?.dismiss()
    val sheet = Dialog(activity)
    sheet.requestWindowFeature(Window.FEATURE_NO_TITLE)
    val density = resources.displayMetrics.density
    val pad = (16 * density).toInt()
    val ink = data.getInt("ink")
    val list = recycled.get()?.takeIf { it.context === activity && it.parent == null } ?: LinearLayout(activity).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(pad, pad, pad, pad)
    }
    recycled.clear()
    val heading = (list.getChildAt(0) as? TextView ?: TextView(activity).also { list.addView(it) }).apply {
      text = data.getString("title")
      textSize = 20f
      setTextColor(ink)
      setPadding(pad, pad, pad, pad)
    }
    var index = 1
    var interactive = false
    val actions = data.getJSONObject("actions")
    for (key in actions.keys()) {
      val row = list.getChildAt(index++) as? Button ?: Button(activity).also {
        list.addView(it, LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
      }
      row.apply {
        text = actions.getString(key)
        isAllCaps = false
        minHeight = (48 * density).toInt()
        setTextColor(ink)
        setBackgroundColor(Color.TRANSPARENT)
        gravity = Gravity.CENTER_VERTICAL or Gravity.START
        setPadding(pad, 0, pad, 0)
        setOnClickListener {
          if (interactive && dialog === sheet && version == expected && sheet.isShowing &&
            isShown && getGlobalVisibleRect(Rect()) && hasWindowFocus()) {
            interactive = false
            sheet.dismiss()
            if (key != "cancel") send(key, gesture)
          }
        }
      }
    }
    if (list.childCount > index) list.removeViews(index, list.childCount - index)
    val scroll = ScrollView(activity).apply { addView(list) }
    sheet.setContentView(scroll)
    sheet.setCanceledOnTouchOutside(true)
    val window = sheet.window ?: return
    var ready = 0.0
    var reported = false
    var listener: Window.OnFrameMetricsAvailableListener? = null
    fun report(draw: Double?) {
      if (reported) return
      reported = true
      listener?.let { window.removeOnFrameMetricsAvailableListener(it) }
      val event = mutableMapOf<String, Any>("inputMs" to expiry.toDouble(), "readyMs" to ready,
        "gesture" to gesture.toDouble(), "binding" to data.getString("key"))
      if (draw != null) event["drawMs"] = draw
      timingSink?.invoke(event) ?: onTiming(event)
    }
    sheet.setOnDismissListener {
      interactive = false
      if (dialog === sheet) dialog = null
      if (showing.get() === sheet) {
        showing.clear()
        if (version == expected && isShown) requestFocus()
      }
      for (i in 1 until list.childCount) list.getChildAt(i).setOnClickListener(null)
      scroll.removeView(list)
      recycled = WeakReference(list)
      report(null)
    }
    sheet.window?.apply {
      setGravity(Gravity.BOTTOM)
      setWindowAnimations(0)
      setBackgroundDrawable(GradientDrawable().apply {
        setColor(data.getInt("surface"))
        cornerRadius = 24 * density
      })
    }
    dialog = sheet
    showing = WeakReference(sheet)
    scroll.viewTreeObserver.addOnPreDrawListener(object : android.view.ViewTreeObserver.OnPreDrawListener {
      override fun onPreDraw(): Boolean {
        scroll.viewTreeObserver.removeOnPreDrawListener(this)
        if (dialog === sheet && version == expected && scroll.isShown && scroll.height > 0 && list.getChildAt(1)?.getGlobalVisibleRect(Rect()) == true) {
          interactive = true
          ready = System.nanoTime() / 1e6
          heading.post { if (heading.isShown) heading.sendAccessibilityEvent(AccessibilityEvent.TYPE_VIEW_FOCUSED) }
        }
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
    window.setLayout(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
    val metrics = Window.OnFrameMetricsAvailableListener { _, frame, dropped ->
      val start = frame.getMetric(FrameMetrics.INTENDED_VSYNC_TIMESTAMP)
      val elapsed = frame.getMetric(FrameMetrics.TOTAL_DURATION)
      val end = (start + elapsed) / 1e6
      report(end.takeIf { dropped == 0 && ready > 0 && elapsed > 0 && end >= ready })
    }
    runCatching { window.addOnFrameMetricsAvailableListener(metrics, handler) }
      .onSuccess { listener = metrics }
    handler.postDelayed({ if (!interactive && dialog === sheet) sheet.dismiss(); report(null) }, 1000)
  }
}
