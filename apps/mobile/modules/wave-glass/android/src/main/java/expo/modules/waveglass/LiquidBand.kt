package expo.modules.waveglass

/** Trace three closed masks for a reveal. Each point starts or continues a
 * contour. All eight inner strips draw the same contour at different offsets. */
internal inline fun liquidBands(
  edge: FloatArray, span: Float, length: Float, radius: Float,
  point: (along: Float, across: Float, first: Boolean) -> Unit,
  draw: (index: Int, offset: Float) -> Unit,
) {
  point(0f, 0f, true)
  point(0f, span, false)
  for (j in edge.lastIndex downTo 0) point(edge[j] - radius, j.toFloat() / edge.lastIndex * span, false)
  draw(-5, 0f)

  val step = radius / 4f
  for (j in edge.indices) point(edge[j], j.toFloat() / edge.lastIndex * span, j == 0)
  for (j in edge.lastIndex downTo 0) point(edge[j] + step, j.toFloat() / edge.lastIndex * span, false)
  for (i in -4..3) draw(i, i * step)

  for (j in edge.indices) point(edge[j] + radius, j.toFloat() / edge.lastIndex * span, j == 0)
  point(length, span, false)
  point(length, 0f, false)
  draw(4, 0f)
}
