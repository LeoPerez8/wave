package expo.modules.waveglass

import android.content.Context
import android.view.Choreographer
import android.view.MotionEvent
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/**
 * The box around every `Press`: it sinks and dims itself on a finger down and restores on the
 * lift, the cancel, or the finger leaving the press rect, on the UI thread whatever JS is doing
 * (#1610). It watches the touches passing through it to the `Pressable` inside; it never takes
 * one, so JS's responder system works as before.
 *
 * [highlighted] (the press a sliding finger is over, or a card's origin) looks the same, with the
 * same timing. With [reduceMotion] it only dims. The scale and alpha are the view's own, which
 * React never sets here, and Fabric's shadow tree never sees them: a measure of the press reads
 * its resting rect.
 */
class WavePressView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  /** How far a full press sinks; large tiles sink less than small buttons. */
  var depth = 0.04f
    set(value) {
      if (field == value) return
      field = value
      show()
    }

  var reduceMotion = false
    set(value) {
      if (field == value) return
      field = value
      show()
    }

  /** A disabled press doesn't move, as its `Pressable` never presses in. */
  var pressEnabled = true
    set(value) {
      field = value
      if (!value && touch.up()) pressed.go(0f, animate = false)
    }

  var highlighted = false
    set(value) {
      if (field == value) return
      field = value
      lit.go(if (value) 1f else 0f, animate = isAttachedToWindow)
    }

  private val touch = PressTouch()
  private val pressed = Channel()
  private val lit = Channel()
  private val density = resources.displayMetrics.density

  /** The downs this view claimed: an outer press doesn't sink with an inner one. */
  private var claimedDown = Long.MIN_VALUE

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    val handled = super.dispatchTouchEvent(event)
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        // An inner press already took this finger: only the innermost one sinks, as in JS.
        if (pressEnabled && innermostDown != event.downTime) {
          innermostDown = event.downTime
          claimedDown = event.downTime
          if (touch.down(event.downTime)) pressed.go(1f, animate = true)
        }
      }
      MotionEvent.ACTION_MOVE ->
        if (claimedDown == event.downTime && touch.move(inPressRect(event))) {
          pressed.go(if (touch.pressed) 1f else 0f, animate = true)
        }
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL ->
        if (claimedDown == event.downTime && touch.up()) pressed.go(0f, animate = true)
    }
    return handled
  }

  /** JS's press-in, for a touch this view may not have seen (the hit slop). */
  fun jsPressIn(stamp: Double) {
    if (pressEnabled && touch.jsPressIn(stamp)) pressed.go(1f, animate = true)
  }

  /** JS's press-out: ends a press only JS saw, or one a gesture handler took over. */
  fun jsRelease(stamp: Double) {
    if (touch.jsRelease(stamp)) pressed.go(0f, animate = true)
  }

  /** Pressability's default press rect: the view grown by 20 dp, 30 dp below. */
  private fun inPressRect(event: MotionEvent): Boolean {
    val x = event.x
    val y = event.y
    return x >= -SLOP_SIDE * density &&
      x <= width + SLOP_SIDE * density &&
      y >= -SLOP_TOP * density &&
      y <= height + SLOP_BOTTOM * density
  }

  // Children fade one by one, with no offscreen layer, as React Native's own views do: the dim
  // looks as Reanimated's opacity on the Pressable did, and costs no layer.
  override fun hasOverlappingRendering(): Boolean = false

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    touch.up()
    pressed.go(0f, animate = false)
    lit.go(if (highlighted) 1f else 0f, animate = false)
  }

  private fun show() {
    val amount = PressLook.amount(pressed.value, lit.value)
    val scale = PressLook.scale(amount, depth, reduceMotion)
    scaleX = scale
    scaleY = scale
    alpha = PressLook.alpha(amount)
  }

  /**
   * One eased value (pressed or lit), stepped on the Choreographer's frames as Reanimated's
   * `withTiming` is: from where it is when a new target comes, over [PressLook.DURATION_MS].
   */
  private inner class Channel : Choreographer.FrameCallback {
    var value = 0f
      private set
    private var from = 0f
    private var to = 0f
    private var startNanos = 0L
    private var running = false

    fun go(target: Float, animate: Boolean) {
      if (!animate) {
        stop()
        from = target
        to = target
        value = target
        show()
        return
      }
      if (to == target && (running || value == target)) return
      from = value
      to = target
      // Choreographer's frame times are on this clock.
      startNanos = System.nanoTime()
      if (!running) {
        running = true
        Choreographer.getInstance().postFrameCallback(this)
      }
    }

    private fun stop() {
      if (running) Choreographer.getInstance().removeFrameCallback(this)
      running = false
    }

    override fun doFrame(frameTimeNanos: Long) {
      val progress = (frameTimeNanos - startNanos) / (PressLook.DURATION_MS * 1_000_000f)
      value = PressLook.at(from, to, progress)
      show()
      if (progress >= 1f) {
        running = false
      } else {
        Choreographer.getInstance().postFrameCallback(this)
      }
    }
  }

  private companion object {
    const val SLOP_SIDE = 20f
    const val SLOP_TOP = 20f
    const val SLOP_BOTTOM = 30f

    /** The down the innermost press under the finger claimed (dispatch reaches it first). */
    var innermostDown = Long.MIN_VALUE
  }
}
