package expo.modules.waveglass

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Rect
import android.graphics.RenderNode
import android.os.Build
import android.os.SystemClock
import android.view.MotionEvent
import android.view.animation.LinearInterpolator
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.widget.HorizontalScrollView
import com.facebook.react.uimanager.PointerEvents
import com.facebook.react.uimanager.ReactPointerEventsView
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
class WaveLiquidView(context: Context, appContext: AppContext) : ExpoView(context, appContext), ReactPointerEventsView {
  // React resolves targets separately from Android's dispatch. A partially
  // covered tile must never open the song underneath the visible one.
  override val pointerEvents: PointerEvents
    get() {
      val betweenPages = interval > 0 && !atRest(scroll?.scrollX ?: 0, stride)
      return if (!subtle && (progress < 1f || glide != null || betweenPages || (direct && childCount == 2))) PointerEvents.BOX_ONLY else PointerEvents.AUTO
    }

  var durationMs = 0
  private var startOffset = 0
  private var movingDirection = "left"
  private val visibleArea = Rect()
  private val onSettled by EventDispatcher()
  private val lens = LiquidLens()
  private var shader: LiquidShader? = null
  private var speed = 0f
  private var sampleTime = 0L
  private var fromRight = false
  private class Glide(val from: Int, val to: Int, val start: Float, val speed: Float,
                      val time: Long, val end: Float) {
    var amount = start
    var velocity = speed
  }
  private var glide: Glide? = null
  var direct = false
  var dragAmount = 0f
    set(value) { field = value; invalidate() }
  var dragSpeed = 0f
    set(value) { field = value; invalidate() }
  var dragFocus = .5f
    set(value) { field = value; invalidate() }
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
      glide = null
      lastScroll = -1
      observe()
    }

  var sequence = 0
    set(value) {
      if (field == value) return
      field = value
      if (value > 0) {
        if (animator == null) progress = 0f
        post {
          if (sequence == value) animateReveal(value)
        }
      }
    }

  // RN truncates snapToInterval to pixels. Paging uses the measured viewport instead.
  private val stride: Float
    get() {
      val viewport = scroll?.width ?: width
      val snap = (interval.toFloat() * resources.displayMetrics.density).toInt()
      return (if (abs(viewport - snap) <= 1) viewport else snap).coerceAtLeast(1).toFloat()
    }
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
        glide = null
        val target = (x / step).roundToInt()
        val previous = (lastScroll / step).roundToInt()
        when {
          jumpFrom < 0 -> {
            jumpFrom = previous
            animateReveal(0, if (target < previous) "right" else "left")
          }
          target == jumpFrom -> {
            jumpFrom = previous
            animateReveal(0, if (movingDirection == "left") "right" else "left")
          }
          // A third destination replaces only the incoming page.
          else -> animateReveal(0, movingDirection)
        }
      } else if (jumpFrom >= 0) {
        stop()
      }
      val now = SystemClock.uptimeMillis()
      if (lastScroll >= 0 && !atRest(x, step)) {
        val elapsed = (now - sampleTime).coerceAtLeast(8L)
        if (atRest(lastScroll, step)) fromRight = x < lastScroll
        val delta = (x - lastScroll) / step
        speed = .55f * speed + .45f * delta * 1000f / elapsed
      } else if (jumpFrom < 0) speed = 0f
      sampleTime = now
      lastScroll = x
      invalidate()
    }
  }

  private fun atRest(x: Int, step: Float): Boolean {
    val page = (x / step).roundToInt()
    if (abs(x - page * step) <= 1f) return true
    // A direct scroll rounds the whole offset, unlike a fling which first
    // truncates one snap interval. The final slide can also hit the rail end.
    val row = scroll ?: return false
    val end = (row.getChildAt(0)?.width ?: 0) - row.width
    if (end > 0 && x == end) return true
    val requested = (page * interval * resources.displayMetrics.density).roundToInt()
    return abs(x - requested) <= 1
  }

  private fun observe() {
    unobserve()
    observer = if (isAttachedToWindow && interval > 0)
      viewTreeObserver.also { it.addOnScrollChangedListener(moved) } else null
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    observe()
  }

  private fun unobserve() {
    observer?.let { if (it.isAlive) it.removeOnScrollChangedListener(moved) }
    observer = null
  }

  override fun onDetachedFromWindow() {
    unobserve()
    glide = null
    lastScroll = -1
    stop()
    super.onDetachedFromWindow()
  }

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    if (height > 0 && (event.actionMasked == MotionEvent.ACTION_DOWN ||
        event.actionMasked == MotionEvent.ACTION_MOVE)) {
      touch = (event.y / height).coerceIn(0f, 1f)
    }
    val row = scroll ?: return super.dispatchTouchEvent(event)
    if (event.actionMasked == MotionEvent.ACTION_DOWN) {
      glide = null
      sampleTime = event.eventTime
      speed = 0f
      startOffset = if (atRest(row.scrollX, stride)) row.scrollX
        else ((row.scrollX / stride).roundToInt() * stride).roundToInt()
    }
    if ((event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_CANCEL) &&
        !atRest(row.scrollX, stride) && jumpFrom < 0 && ValueAnimator.areAnimatorsEnabled()) {
      val position = row.scrollX / stride
      val from = position.toInt() + if (fromRight) 1 else 0
      val to = from + if (fromRight) -1 else 1
      val start = (abs(position - from) * 1.18f).coerceAtMost(1f)
      val velocity = when {
        event.eventTime - sampleTime > 90L -> 0f
        fromRight -> -speed
        else -> speed
      }
      val advance = event.actionMasked == MotionEvent.ACTION_UP &&
        (start > .39f || (start > .08f && velocity > .85f))
      glide = Glide(from, to, start, velocity, event.eventTime, if (advance) 1f else 0f)
      invalidate()
    }
    val handled = super.dispatchTouchEvent(event)
    if (event.actionMasked == MotionEvent.ACTION_CANCEL && row.scrollX != startOffset) {
      if (ValueAnimator.areAnimatorsEnabled()) row.smoothScrollTo(startOffset, 0)
      else row.scrollTo(startOffset, 0)
    }
    return handled
  }

  private fun releasePages() {
    if (Build.VERSION.SDK_INT >= 33) shader?.release()
    if (first.hasDisplayList()) first.discardDisplayList()
    if (second.hasDisplayList()) second.discardDisplayList()
  }

  private fun stop() {
    animator?.cancel()
    jumpFrom = -1
    releasePages()
  }

  private fun animateReveal(token: Int, axis: String = direction) {
    val continuing = animator != null
    val start = when {
      !continuing -> 0f
      axis == movingDirection -> progress
      else -> 1f - progress
    }
    movingDirection = axis
    animator?.removeAllListeners()
    animator?.cancel()
    if (!ValueAnimator.areAnimatorsEnabled() || !isAttachedToWindow ||
      !isShown || !getGlobalVisibleRect(visibleArea)) {
      finish(token)
      return
    }
    progress = start
    animator = ValueAnimator.ofFloat(0f, 1f).apply {
      interpolator = LinearInterpolator()
      duration = (durationMs * (1f - start).coerceAtLeast(.28f)).toLong()
      addUpdateListener {
        if (!getGlobalVisibleRect(visibleArea)) {
          it.cancel()
          return@addUpdateListener
        }
        val t = it.animatedValue as Float
        progress = start + (1f - start) * t * t * (3f - 2f * t)
        speed = 6f * t * (1f - t) * (1f - start)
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
    speed = 0f
    jumpFrom = -1
    releasePages()
    invalidate()
    if (token > 0) onSettled(mapOf("sequence" to token))
  }

  override fun dispatchDraw(canvas: Canvas) {
    if (canvas.isHardwareAccelerated && width > 0 && height > 0 && ValueAnimator.areAnimatorsEnabled()) {
      if (direct && childCount == 2) {
        drawPair(canvas, getChildAt(0), getChildAt(1), dragAmount, direction, dragFocus, dragSpeed)
        return
      }
      if (interval > 0 && drawPager(canvas)) return
      if (interval == 0.0 && childCount == 2 && progress < 1f) {
        drawPair(canvas, getChildAt(0), getChildAt(1), progress, direction, .5f)
        return
      }
    }
    glide = null
    releasePages()
    if (interval == 0.0 && childCount == 2) drawChild(canvas, getChildAt(if (direct) 0 else 1), drawingTime)
    else super.dispatchDraw(canvas)
  }

  // Keep native snap, selection and accessibility authoritative. The lens can
  // finish its smoothstep after the scroll view has already reached its stop.
  private fun glideFrame(position: Float, resting: Boolean): Glide? {
    val frame = glide ?: return null
    val offset = (position - frame.from) * (frame.to - frame.from)
    if (offset !in -.01f..1.01f) {
      glide = null
      return null
    }
    if (resting && frame.end != offset.roundToInt().toFloat()) {
      val corrected = Glide(frame.from, frame.to, frame.amount, frame.velocity,
        SystemClock.uptimeMillis(), offset.roundToInt().toFloat())
      glide = corrected
      postInvalidateOnAnimation()
      return corrected
    }
    val distance = frame.end - frame.start
    val duration = durationMs * abs(distance).coerceAtLeast(.28f)
    val t = ((SystemClock.uptimeMillis() - frame.time) / duration).coerceIn(0f, 1f)
    if (t >= 1f && resting) {
      glide = null
      return null
    }
    if (t < 1f) postInvalidateOnAnimation()
    frame.amount = frame.start + distance * t * t * (3f - 2f * t)
    frame.velocity = (1f - t) * (frame.speed + 6f * t * distance)
    return frame
  }

  private fun drawPager(canvas: Canvas): Boolean {
    val row = scroll ?: return false
    val pages = row.getChildAt(0) as? ViewGroup ?: return false
    val step = stride
    if (lastScroll < 0) lastScroll = row.scrollX
    val position = row.scrollX / step
    val jump = jumpFrom >= 0
    val resting = atRest(row.scrollX, step)
    val frame = glideFrame(position, resting)
    if (!jump && frame == null && resting) return false
    val from = frame?.from ?: if (jump) jumpFrom else position.toInt()
    val to = frame?.to ?: if (jump) position.roundToInt() else from + 1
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
    when {
      frame != null -> drawPair(canvas, a, b, frame.amount, if (to < from) "right" else "left", touch, frame.velocity)
      jump -> drawPair(canvas, a, b, progress, movingDirection, .5f)
      fromRight -> drawPair(canvas, b, a, (to - position) * 1.18f, "right", touch, -speed)
      else -> drawPair(canvas, a, b, (position - from) * 1.18f, "left", touch)
    }
    canvas.restore()
    return true
  }

  private fun drawPair(canvas: Canvas, a: View, b: View, fraction: Float, axis: String, focus: Float, velocity: Float = speed) {
    val amount = fraction.coerceIn(0f, 1f)
    record(first, a)
    record(second, b)
    if (Build.VERSION.SDK_INT >= 33) {
      val effect = shader ?: LiquidShader().also { shader = it }
      effect.draw(canvas, first, second, amount, axis, focus, velocity)
    } else {
      lens.draw(canvas, first, second, amount, axis, focus, subtle)
    }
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
