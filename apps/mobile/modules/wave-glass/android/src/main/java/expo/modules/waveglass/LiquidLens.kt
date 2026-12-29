package expo.modules.waveglass

import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RenderNode
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.min
import kotlin.math.sin

/** A narrow moving lens. The broad areas on either side each draw once.
 * Bending a shared contour keeps the two pages joined, even on Android 12. */
internal class LiquidLens {
  private val edge = Path()
  private val band = Path()
  private val light = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }

  fun draw(
    canvas: Canvas, a: RenderNode, b: RenderNode, progress: Float,
    direction: String, focus: Float, subtle: Boolean,
  ) {
    val vertical = direction == "up" || direction == "down"
    val reverse = direction == "right" || direction == "down"
    val length = (if (vertical) a.height else a.width).toFloat()
    val span = (if (vertical) a.width else a.height).toFloat()
    val amount = min(1f, min(progress, 1f - progress) * 6f).coerceAtLeast(0f)
    val radius = length * amount * (if (subtle) .055f else .085f)
    // Anchor the contour in screen space. Swapping pages and complementing
    // progress on reversal must leave every point of the edge in place.
    val position = if (reverse) progress else 1f - progress
    val centre = length * position
    edge.rewind()
    for (i in 0..32) {
      val t = i / 32f
      val d = (t - focus) * 4f
      val bow = -exp(-d * d)
      val wave = sin(2 * PI * (t + (1f - position) * .34)).toFloat()
      val x = centre + radius * (bow + .34f * wave)
      val y = t * span
      val px = if (vertical) y else x
      val py = if (vertical) x else y
      if (i == 0) edge.moveTo(px, py) else edge.lineTo(px, py)
    }
    canvas.save()
    canvas.clipRect(0, 0, a.width, a.height)
    val low = if (reverse) b else a
    val high = if (reverse) a else b
    // Clip successive slices of the same recorded page. No bitmap copies,
    // texture readbacks or shader compilation on the gesture path.
    for (i in -5..4) {
      val start = if (i == -5) -2f * length else i * radius / 4f
      val end = if (i == 4) 2f * length else (i + 1) * radius / 4f
      val offset = if (vertical) 0f else start
      val top = if (vertical) start else 0f
      band.rewind()
      band.addPath(edge, offset, top)
      if (vertical) {
        band.lineTo(span, 4 * length + start)
        band.lineTo(0f, 4 * length + start)
      } else {
        band.lineTo(4 * length + start, span)
        band.lineTo(4 * length + start, 0f)
      }
      band.close()
      canvas.save()
      canvas.clipPath(band)
      band.offset(if (vertical) 0f else end - start, if (vertical) end - start else 0f)
      canvas.clipOutPath(band)
      val u = (i + .5f) / 4f
      val shift = if (i == -5 || i == 4) 0f else -radius * u * exp(-3f * u * u) * 1.25f
      if (vertical) canvas.translate(0f, shift) else canvas.translate(shift, 0f)
      canvas.drawRenderNode(if (i < 0) low else high)
      canvas.restore()
    }
    light.strokeWidth = radius * .48f
    light.color = 0x18D1F7FF
    canvas.drawPath(edge, light)
    light.strokeWidth = radius * .065f
    light.color = 0x66FFFFFF
    canvas.drawPath(edge, light)
    canvas.restore()
  }
}
