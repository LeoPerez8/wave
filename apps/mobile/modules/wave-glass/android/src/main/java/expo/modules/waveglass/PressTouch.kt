package expo.modules.waveglass

/**
 * Whether a [WavePressView] looks pressed, from the touches it sees itself and from JS's
 * press-in and press-out, which can arrive long after the finger has lifted when JS is busy.
 *
 * The view's own touches decide first: a finger down presses it, leaving the press rect
 * restores it, coming back presses it again, and a lift or cancel restores it. JS adds what the
 * view can't see: a press in the hit slop, outside the view, and a press JS ended while the
 * finger is still down (a gesture handler took the touch over). JS's signals carry the time of
 * the touch event they came from (`nativeEvent.timestamp`, the same uptime clock as
 * `MotionEvent`), so a late one for a touch the view already showed is dropped.
 *
 * Every call returns whether [pressed] changed.
 */
class PressTouch {
  var pressed = false
    private set

  /** The down time of the last touch the view saw, kept after it lifts. */
  private var shownDown = NONE

  /** That touch's finger is still down. */
  private var touching = false

  /** JS ended the touch still down: it stays restored until the next one. */
  private var releasedByJs = false

  /** The time of a press only JS saw, until it ends. */
  private var jsOnly = NONE.toDouble()

  fun down(downTime: Long): Boolean {
    shownDown = downTime
    touching = true
    releasedByJs = false
    jsOnly = NONE.toDouble()
    return show(true)
  }

  /** The finger moved: [inside] the view's press rect or out of it. */
  fun move(inside: Boolean): Boolean =
    if (touching && !releasedByJs) show(inside) else false

  /** The finger lifted, or the touch was cancelled. */
  fun up(): Boolean {
    val wasTouching = touching
    touching = false
    releasedByJs = false
    return if (wasTouching) show(false) else false
  }

  fun jsPressIn(stamp: Double): Boolean {
    if (touching || stamp <= shownDown + SAME_MS) return false
    jsOnly = stamp
    return show(true)
  }

  fun jsRelease(stamp: Double): Boolean {
    if (jsOnly != NONE.toDouble() && stamp >= jsOnly - SAME_MS) {
      jsOnly = NONE.toDouble()
      return show(false)
    }
    if (touching && stamp >= shownDown - SAME_MS) {
      releasedByJs = true
      return show(false)
    }
    return false
  }

  private fun show(value: Boolean): Boolean {
    if (pressed == value) return false
    pressed = value
    return true
  }

  private companion object {
    const val NONE = Long.MIN_VALUE / 2

    /** JS's timestamps are the same milliseconds, as a double. */
    const val SAME_MS = 1.0
  }
}
