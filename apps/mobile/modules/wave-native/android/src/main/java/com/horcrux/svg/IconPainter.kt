package com.horcrux.svg

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF

/**
 * Paints an icon's paths the way react-native-svg paints them in its own view (#3487). It lives in
 * react-native-svg's package to call its path parser and view box, which are private to it: another
 * parser rounds arcs its own way, and the icon's edges would change. Main thread only, like them.
 */
object IconPainter {
  /** The side of the box Tabler draws an icon in. */
  private const val BOX = 24f

  /** [stroke] is in the icon's own units; 0 fills the paths. */
  fun paint(paths: List<String>, stroke: Float, ink: Int, width: Int, height: Int, density: Float): Bitmap {
    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    val box = RectF(0f, 0f, BOX * density, BOX * density)
    val view = RectF(0f, 0f, width.toFloat(), height.toFloat())
    canvas.concat(ViewBox.getTransform(box, view, "xMidYMid", 0))
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    paint.color = ink
    if (stroke > 0f) {
      paint.style = Paint.Style.STROKE
      paint.strokeCap = Paint.Cap.ROUND
      paint.strokeJoin = Paint.Join.ROUND
      paint.strokeWidth = stroke * density
    }
    PathParser.mScale = density
    // One by one: where two strokes cross, their soft edges add up.
    for (path in paths) canvas.drawPath(PathParser.parse(path), paint)
    return bitmap
  }
}
