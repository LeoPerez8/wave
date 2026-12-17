package expo.modules.wavenative

import android.content.Context
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import com.facebook.react.common.assets.ReactFontManager
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import expo.modules.wavenative.menu.NativeMenuCommand
import expo.modules.wavenative.menu.NativeMenuPlan
import expo.modules.wavenative.menu.NativeMenuRequest
import expo.modules.wavenative.menu.NativeMenuTheme
import expo.modules.wavenative.menu.NativeMenus
import kotlin.math.abs
import kotlin.math.roundToInt
import org.json.JSONObject

/** Library's fixed section order comes from Core. Keep the same buttons across count,
 * palette and invite changes so the scroll parent and TalkBack retain their targets. */
class LibraryViewportView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true
  private val onAction by EventDispatcher()
  private val onContentHeight by EventDispatcher()
  private val column = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
  private val density = resources.displayMetrics.density
  private val font = ReactFontManager.getInstance().getTypeface("Inter", Typeface.NORMAL, context.assets)
  private val slop = ViewConfiguration.get(context).scaledTouchSlop
  private var snapshot: String? = null
  private var revision = 0L
  private var sequence = 0L
  private var measured = 0
  private var delay = 0L
  private var theme = NativeMenuTheme.DEFAULT

  init { addView(column, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)) }

  private fun dp(value: Int) = (density * value).roundToInt()

  /** The Activity window's one menu host (React Native's views may wrap their Activity's context). */
  private fun menus(view: View) = NativeMenus.hostOf(view, appContext.currentActivity)

  fun setSnapshot(json: String?) {
    if (json == snapshot) return
    val data = json?.let { JSONObject(it) } ?: return
    val rows = data.getJSONArray("rows")
    if (rows.length() !in 1..16) return
    snapshot = json
    revision++
    delay = data.getLong("delay")
    theme = NativeMenuTheme(data.optInt("surface", NativeMenuTheme.DEFAULT.surface), data.getInt("ink"),
      data.optInt("danger", data.getInt("ink")), data.getInt("divider"), data.optInt("scrim", NativeMenuTheme.DEFAULT.scrim))
    for (i in 0 until rows.length()) {
      val item = rows.getJSONObject(i)
      val id = item.getString("id")
      val existing = column.getChildAt(i) as? Entry
      val row = if (existing?.slug == id) existing else {
        if (existing != null) column.removeViewAt(i)
        Entry(id).also { column.addView(it, i) }
      }
      row.bind(item, data)
    }
    while (column.childCount > rows.length()) column.removeViewAt(column.childCount - 1)
    requestLayout()
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    super.onLayout(changed, left, top, right, bottom)
    if (width <= 0 || revision == 0L) return
    column.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY),
      MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED))
    column.layout(0, 0, width, column.measuredHeight)
    if (measured != column.measuredHeight) {
      measured = column.measuredHeight
      onContentHeight(mapOf("height" to measured / density))
    }
  }

  private inner class Entry(val slug: String) : LinearLayout(this@LibraryViewportView.context) {
    private val label = text(20)
    private val count = text(15).apply { fontFeatureSettings = "tnum" }
    private val dot = View(context)
    private val dotDrawable = GradientDrawable().apply { shape = GradientDrawable.OVAL }
    private val line = View(context)
    private val body = LinearLayout(context)
    private var xDown = 0f
    private var yDown = 0f
    /** Core's plan for this entry's menu, published with the column (#2251); null opens it in JS. */
    private var menu: NativeMenuPlan? = null
    private val hold = Runnable {
      if (isPressed && isShown) {
        cancel()
        performLongClick()
      }
    }

    private fun text(size: Int) = TextView(context).apply {
      typeface = font
      textSize = size.toFloat()
      importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    init {
      orientation = VERTICAL
      importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
      isFocusable = true
      body.apply {
        gravity = Gravity.CENTER_VERTICAL
        setPadding(0, dp(4), 0, dp(4))
        addView(label, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
        addView(dot, LayoutParams(dp(8), dp(8)).apply { rightMargin = dp(8) })
        addView(count)
      }
      dot.background = dotDrawable
      addView(body, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
      addView(line, LayoutParams(LayoutParams.MATCH_PARENT, 1))
      setOnClickListener {
        performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
        emit("press")
      }
      setOnLongClickListener { if (!showMenu()) emit("hold"); true }
    }

    override fun getAccessibilityClassName(): CharSequence = Button::class.java.name

    fun bind(item: JSONObject, data: JSONObject) {
      cancel()
      // The row's height comes from JS (`grid.libraryEntry`); larger text grows it.
      body.minimumHeight = dp(data.getInt("row")) - 1
      menu = item.optJSONObject("menu")?.let(NativeMenuPlan::fromJson)
      // A menu open from this entry follows its newer plan; another item closes it.
      menus(this)?.follow(this, menu)
      isLongClickable = item.getBoolean("hold")
      contentDescription = item.getString("description")
      label.text = item.getString("label")
      count.text = item.getString("detail")
      label.setTextColor(data.getInt("ink"))
      count.setTextColor(data.getInt("secondary"))
      line.setBackgroundColor(data.getInt("divider"))
      dot.visibility = if (item.getBoolean("changed")) VISIBLE else GONE
      dotDrawable.setColor(data.getInt("accent"))
    }

    /** Opens this entry's published plan in the Activity's one menu host, on the UI thread. */
    private fun showMenu(): Boolean {
      val plan = menu ?: return false
      if (!isShown || !isAttachedToWindow) return false
      return menus(this)?.show(NativeMenuRequest(this, plan, theme, current = { menu },
        onAction = { command -> emit("menu", command) })) ?: false
    }

    private fun emit(action: String, command: NativeMenuCommand? = null) {
      if (!isShown || !isAttachedToWindow) return
      val location = IntArray(2)
      getLocationInWindow(location)
      val event = mutableMapOf<String, Any>("revision" to revision, "requestId" to ++sequence, "id" to slug,
        "action" to action, "left" to location[0] / density, "top" to location[1] / density,
        "right" to (location[0] + width) / density, "bottom" to (location[1] + height) / density)
      if (command != null) {
        event["menuAction"] = command.action
        event["item"] = command.item
        event["menuRevision"] = command.revision.toDouble()
        event["gesture"] = command.gesture.toDouble()
      }
      onAction(event)
    }

    private fun cancel() {
      removeCallbacks(hold)
      isPressed = false
      alpha = 1f
    }

    override fun onVisibilityChanged(changedView: View, visibility: Int) {
      super.onVisibilityChanged(changedView, visibility)
      if (visibility != VISIBLE && isPressed) cancel()
    }

    override fun onDetachedFromWindow() {
      cancel()
      super.onDetachedFromWindow()
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
      when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          xDown = event.x
          yDown = event.y
          isPressed = true
          alpha = 0.65f
          if (isLongClickable) postDelayed(hold, delay)
        }
        MotionEvent.ACTION_MOVE -> if (abs(event.x - xDown) > slop || abs(event.y - yDown) > slop) cancel()
        MotionEvent.ACTION_CANCEL, MotionEvent.ACTION_POINTER_DOWN -> cancel()
        MotionEvent.ACTION_UP -> if (isPressed) {
          cancel()
          performClick()
        }
      }
      return true
    }
  }
}
