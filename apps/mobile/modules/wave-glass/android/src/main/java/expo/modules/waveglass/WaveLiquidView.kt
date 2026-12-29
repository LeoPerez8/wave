package expo.modules.waveglass

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.RenderNode
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.widget.HorizontalScrollView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * The scroll view still owns paging, taps and accessibility. During a drag draw
 * its two page views at the same origin through the lens. For a replacement,
 * React keeps two keyed children until the native animation settles.
 */
class WaveLiquidView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onSettled by EventDispatcher()
  private val lens = LiquidLens()
  private val first = RenderNode("Wave outgoing")
  private val second = RenderNode("Wave incoming")
  private var animator: ValueAnimator? = null
  private var progress = 1f
  private var touch = .5f
  private var lastScroll = -1
  private var jumpFrom = -1
  var direction = "left"
  var subtle = false
  var interval = 0.0
    set(value) {
      if (field == value) return
      field = value
      lastScroll = -1
      observe()
    }

  var sequence = 0
    set(value) {
      if (field == value) return
      field = value
      if (value > 0) {
        progress = 0f
        post {
          if (sequence == value) animateReveal(value)
        }
      }
    }

  private val stride get() = (interval * resources.displayMetrics.density).toFloat()
  private val scroll get() = getChildAt(0) as? HorizontalScrollView
  private var observer: ViewTreeObserver? = null
  private val moved = ViewTreeObserver.OnScrollChangedListener {
    val x = scroll?.scrollX ?: return@OnScrollChangedListener
    if (x != lastScroll) {
      // A tab press can jump straight to a remembered, non-adjacent page.
      val step = stride
      if (lastScroll >= 0 && step > 0 && abs(x - lastScroll) >= step - 1 &&
        atRest(x, step) && atRest(lastScroll, step)
      ) {
        stop()
        jumpFrom = (lastScroll / step).roundToInt()
        animateReveal(0)
      } else if (jumpFrom >= 0) {
        stop()
      }
      lastScroll = x
      invalidate()
    }
  }

  private fun atRest(x: Int, step: Float) = abs(x - (x / step).roundToInt() * step) <= 1f

  private fun observe() {
    observer?.let { if (it.isAlive) it.removeOnScrollChangedListener(moved) }
    observer = if (isAttachedToWindow && interval > 0)
      viewTreeObserver.also { it.addOnScrollChangedListener(moved) } else null
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    observe()
  }

  override fun onDetachedFromWindow() {
    observer?.let { if (it.isAlive) it.removeOnScrollChangedListener(moved) }
    observer = null
    lastScroll = -1
    stop()
    super.onDetachedFromWindow()
  }

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    if (height > 0 && (event.actionMasked == MotionEvent.ACTION_DOWN ||
        event.actionMasked == MotionEvent.ACTION_MOVE)) {
      touch = (event.y / height).coerceIn(0f, 1f)
    }
    return super.dispatchTouchEvent(event)
  }

  private fun releasePages() {
    first.discardDisplayList()
    second.discardDisplayList()
  }

  private fun stop() {
    animator?.cancel()
    jumpFrom = -1
    releasePages()
  }

  private fun animateReveal(token: Int) {
    animator?.cancel()
    if (!ValueAnimator.areAnimatorsEnabled() || !isAttachedToWindow) {
      finish(token)
      return
    }
    progress = 0f
    animator = ValueAnimator.ofFloat(0f, 1f).apply {
      duration = if (subtle) 300L else 460L
      addUpdateListener {
        progress = it.animatedValue as Float
        invalidate()
      }
      addListener(object : AnimatorListenerAdapter() {
        override fun onAnimationEnd(animation: Animator) = finish(token)
      })
      start()
    }
  }

  private fun finish(token: Int) {
    animator = null
    progress = 1f
    jumpFrom = -1
    releasePages()
    invalidate()
    if (token > 0) onSettled(mapOf("sequence" to token))
  }

  override fun dispatchDraw(canvas: Canvas) {
    if (canvas.isHardwareAccelerated && width > 0 && height > 0 && ValueAnimator.areAnimatorsEnabled()) {
      if (interval > 0 && drawPager(canvas)) return
      if (interval == 0.0 && childCount == 2 && progress < 1f) {
        drawPair(canvas, getChildAt(0), getChildAt(1), progress, direction, .5f)
        return
      }
    }
    releasePages()
    if (interval == 0.0 && childCount == 2) drawChild(canvas, getChildAt(1), drawingTime)
    else super.dispatchDraw(canvas)
  }

  private fun drawPager(canvas: Canvas): Boolean {
    val row = scroll ?: return false
    val pages = row.getChildAt(0) as? ViewGroup ?: return false
    val step = stride
    if (lastScroll < 0) lastScroll = row.scrollX
    val position = row.scrollX / step
    val jump = jumpFrom >= 0
    if (!jump && atRest(row.scrollX, step)) return false
    val from = if (jump) jumpFrom else position.toInt()
    val to = if (jump) position.roundToInt() else from + 1
    val a = pages.getChildAt(from) ?: return false
    val b = pages.getChildAt(to) ?: return false
    if (a.width == 0 || b.width == 0) return false
    // The Recap rail leaves neighbouring posters peeking outside the centre.
    val inset = (width - a.width) / 2
    if (inset > 0) {
      canvas.save()
      canvas.clipOutRect(inset, 0, inset + a.width, height)
      super.dispatchDraw(canvas)
      canvas.restore()
    }
    canvas.save()
    canvas.translate(inset.toFloat(), 0f)
    drawPair(canvas, a, b, if (jump) progress else position - from,
      if (from > to) "right" else "left", if (jump) .5f else touch)
    canvas.restore()
    return true
  }

  private fun drawPair(canvas: Canvas, a: View, b: View, fraction: Float, axis: String, focus: Float) {
    // Record once per page, reusing its display list for every refracted strip.
    record(first, a)
    record(second, b)
    lens.draw(canvas, first, second, fraction, axis, focus, subtle)
  }

  private fun record(node: RenderNode, page: View) {
    node.setPosition(0, 0, page.width, height)
    val target = node.beginRecording()
    try {
      page.draw(target)
    } finally {
      node.endRecording()
    }
  }
}
