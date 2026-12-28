package expo.modules.wavenative

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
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

  init { addView(column, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)) }

  private fun dp(value: Int) = (density * value).roundToInt()

  fun setSnapshot(json: String?) {
    if (json == snapshot) return
    val data = json?.let { JSONObject(it) } ?: return
    val rows = data.getJSONArray("rows")
    if (rows.length() !in 1..16) return
    snapshot = json
    revision++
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
    private val glyph = EntryGlyph(context)
    private val dot = View(context)
    private val dotDrawable = GradientDrawable().apply { shape = GradientDrawable.OVAL }
    private val line = View(context)
    private val body = LinearLayout(context)
    private var xDown = 0f
    private var yDown = 0f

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
        addView(glyph, LayoutParams(dp(22), dp(22)).apply { rightMargin = dp(12) })
        addView(label, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
        addView(dot, LayoutParams(dp(8), dp(8)).apply { rightMargin = dp(8) })
        addView(count)
      }
      dot.background = dotDrawable
      addView(body, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
      addView(line, LayoutParams(LayoutParams.MATCH_PARENT, 1))
      setOnClickListener {
        performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
        emit()
      }
    }

    override fun getAccessibilityClassName(): CharSequence = Button::class.java.name

    fun bind(item: JSONObject, data: JSONObject) {
      cancel()
      // The row's height comes from JS (`grid.libraryEntry`); larger text grows it.
      body.minimumHeight = dp(data.getInt("row")) - 1
      contentDescription = item.getString("description")
      label.text = item.getString("label")
      glyph.kind = item.getString("icon")
      count.text = item.getString("detail")
      label.setTextColor(data.getInt("ink"))
      glyph.ink = data.getInt("ink")
      count.setTextColor(data.getInt("secondary"))
      line.setBackgroundColor(data.getInt("divider"))
      dot.visibility = if (item.getBoolean("changed")) VISIBLE else GONE
      dotDrawable.setColor(data.getInt("accent"))
    }

    private fun emit() {
      if (isShown && isAttachedToWindow)
        onAction(mapOf("revision" to revision, "requestId" to ++sequence, "id" to slug))
    }

    private fun cancel() {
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

  /** A thin 24dp category glyph; its fixed slot does not affect the entry row's height. */
  private inner class EntryGlyph(context: Context) : View(context) {
    var kind: String = "songs"
      set(value) { field = value; invalidate() }
    var ink: Int = 0
      set(value) { field = value; invalidate() }
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeCap = Paint.Cap.ROUND
      strokeJoin = Paint.Join.ROUND
      strokeWidth = 1.65f
    }

    override fun onDraw(canvas: Canvas) {
      super.onDraw(canvas)
      paint.color = ink
      val scale = minOf(width, height) / 24f
      canvas.save()
      canvas.translate((width - 24 * scale) / 2f, (height - 24 * scale) / 2f)
      canvas.scale(scale, scale)
      when (kind) {
        "songs" -> {
          line(canvas, 9f, 17f, 9f, 5f); line(canvas, 9f, 5f, 20f, 3f); line(canvas, 20f, 3f, 20f, 15f)
          circle(canvas, 6f, 18f, 3f); circle(canvas, 17f, 16f, 3f)
        }
        "playlists" -> {
          line(canvas, 3f, 6f, 14f, 6f); line(canvas, 3f, 11f, 14f, 11f); line(canvas, 3f, 16f, 10f, 16f)
          line(canvas, 18f, 9f, 18f, 17f); line(canvas, 18f, 9f, 22f, 10f); circle(canvas, 16f, 18f, 2f)
        }
        "albums" -> {
          canvas.drawCircle(12f, 12f, 10f, paint); canvas.drawCircle(12f, 12f, 3f, paint)
        }
        "artists" -> {
          canvas.drawCircle(12f, 7f, 4f, paint)
          val path = Path().apply { moveTo(4f, 21f); lineTo(4f, 19f); cubicTo(4f, 14f, 20f, 14f, 20f, 19f); lineTo(20f, 21f) }
          canvas.drawPath(path, paint)
        }
        "genres" -> {
          line(canvas, 3f, 10f, 3f, 14f); line(canvas, 7f, 5f, 7f, 19f); line(canvas, 11f, 3f, 11f, 21f)
          line(canvas, 15f, 7f, 15f, 17f); line(canvas, 19f, 10f, 19f, 14f)
        }
        "favorites" -> {
          val path = Path().apply {
            moveTo(12f, 2.5f); lineTo(14.9f, 8.5f); lineTo(21.5f, 9.4f); lineTo(16.7f, 14f)
            lineTo(17.8f, 20.7f); lineTo(12f, 17.5f); lineTo(6.2f, 20.7f); lineTo(7.3f, 14f)
            lineTo(2.5f, 9.4f); lineTo(9.1f, 8.5f); close()
          }
          canvas.drawPath(path, paint)
        }
        else -> {
          line(canvas, 3f, 10f, 3f, 14f); line(canvas, 7f, 5f, 7f, 19f); line(canvas, 11f, 3f, 11f, 21f)
          line(canvas, 15f, 7f, 15f, 17f); line(canvas, 19f, 10f, 19f, 14f)
        }
      }
      canvas.restore()
    }

    private fun line(canvas: Canvas, x1: Float, y1: Float, x2: Float, y2: Float) =
      canvas.drawLine(x1, y1, x2, y2, paint)
    private fun circle(canvas: Canvas, x: Float, y: Float, radius: Float) =
      canvas.drawCircle(x, y, radius, paint)
  }
}
