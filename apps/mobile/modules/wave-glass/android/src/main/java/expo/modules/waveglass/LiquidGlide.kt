package expo.modules.waveglass

import kotlin.math.abs
import kotlin.math.roundToInt

/** The first native scroll after release tells us which way the pager snapped.
 * Until then keep the exact frame that was under the finger. */
internal class LiquidGlide(
  val from: Int, val to: Int, private val release: Float,
  private var start: Float, private var speed: Float, private val duration: Float,
) {
  var amount = start
    private set
  var velocity = speed
    private set
  private var lastPosition = release
  private var lastMove = -1L
  var snapPage: Int? = null
    private set
  private var time = 0L
  private var end: Float? = null

  fun update(position: Float, resting: Boolean, now: Long): Boolean {
    val offset = (position - from) * (to - from)
    if (offset !in -.01f..1.01f || duration <= 0f) return false
    // A skipped ScrollView draw can leave a release between pages. Give the
    // native snap the first move, then recover only if it stops advancing.
    if (lastMove < 0 || position != lastPosition) {
      lastPosition = position
      lastMove = now
    }
    if (!resting && now - lastMove >= 120L && snapPage == null) {
      val target = end ?: offset.roundToInt().toFloat()
      snapPage = if (target == 1f) to else from
    }
    val destination = when {
      resting -> offset.roundToInt().toFloat()
      snapPage != null -> if (snapPage == to) 1f else 0f
      end != null -> end!!
      position == release -> return true
      (position - release) * (to - from) > 0f -> 1f
      else -> 0f
    }
    if (destination != end) {
      time = now
      end = destination
      start = amount
      speed = velocity
    }
    val distance = destination - start
    val t = ((now - time) / (duration * abs(distance).coerceAtLeast(.28f))).coerceIn(0f, 1f)
    amount = start + distance * t * t * (3f - 2f * t)
    velocity = (1f - t) * (speed + 6f * t * distance)
    return t < 1f || (!resting && snapPage == null)
  }
}

/** A reversal within a page keeps the lens attached to its original side.
 * A drag can cross the origin without sampling its exact resting pixel. */
internal fun liquidFromRight(previous: Int, current: Int, step: Float, wasAtRest: Boolean, fromRight: Boolean): Boolean =
  if (wasAtRest || (previous / step).toInt() != (current / step).toInt()) current < previous else fromRight

/** Bound both axes during a poster swipe, including tall full-screen rails. */
internal fun liquidRasterWidth(width: Int, height: Int): Int =
  if (height > width * 3 / 2) minOf(width, 360, (720 * width / height).coerceAtLeast(1)) else width
