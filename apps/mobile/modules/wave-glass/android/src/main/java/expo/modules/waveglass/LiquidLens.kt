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
  private val contour = FloatArray(33)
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
    for (i in contour.indices) {
      val t = i.toFloat() / contour.lastIndex
      val d = (t - focus) * 4f
      val bow = -exp(-d * d)
      val wave = sin(2 * PI * (t + (1f - position) * .34)).toFloat()
      val x = centre + radius * (bow + .34f * wave)
      contour[i] = x
      val y = t * span
      val px = if (vertical) y else x
      val py = if (vertical) x else y
      if (i == 0) edge.moveTo(px, py) else edge.lineTo(px, py)
    }
    canvas.save()
    canvas.clipRect(0, 0, a.width, a.height)
    val low = if (reverse) b else a
    val high = if (reverse) a else b
    // The eight refracting strips share one narrow mask. Translate its clip,
    // then undo that translation so only the lens shift affects the page.
    liquidBands(contour, span, length, radius, { along, across, first ->
      val x = if (vertical) across else along
      val y = if (vertical) along else across
      if (first) {
        band.rewind()
        band.moveTo(x, y)
      } else band.lineTo(x, y)
    }) { i, offset ->
      band.close()
      val outer = i == -5 || i == 4
      canvas.save()
      if (vertical) canvas.translate(0f, offset) else canvas.translate(offset, 0f)
      canvas.clipPath(band)
      val u = (i + .5f) / 4f
      val shift = if (outer) 0f else -radius * u * exp(-3f * u * u) * 1.25f - offset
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
