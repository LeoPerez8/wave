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
import android.view.animation.AnimationUtils
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.widget.HorizontalScrollView
import com.facebook.react.uimanager.PointerEvents
import com.facebook.react.uimanager.ReactPointerEventsView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.abs
import kotlin.math.roundToInt

/** The crossfade a change goes with, as the player reports it. */
class LiquidMixRecord : Record {
  /** When it joined the songs, on the uptime clock. */
  @Field val startedAt: Double = 0.0
  /** When a beat falls after its start, and how far apart they are; null when none is known. */
  @Field val beatInMs: Double? = null
  @Field val periodMs: Double? = null
}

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
      // A crossfade's turn is long enough to be touched, and both covers act on the playing song.
      return if (!subtle && turn == null && (progress < 1f || glide != null || betweenPages || beside != null)) PointerEvents.BOX_ONLY else PointerEvents.AUTO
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
  private var glide: LiquidGlide? = null
  /** A finger drags between the children, each found by its page ([liquidPageId]) and never by its place. */
  var direct = false
  var page = 0
    set(value) { if (field != value) { field = value; invalidate() } }
  var dragPage = 0
    set(value) { if (field != value) { field = value; invalidate() } }
  /** How far the next page has come, or below zero the one before. */
  var dragAmount = 0f
    set(value) { if (field != value) { field = value; invalidate() } }
  var dragSpeed = 0f
    set(value) { if (field != value) { field = value; invalidate() } }
  var dragFocus = .5f
    set(value) { if (field != value) { field = value; invalidate() } }
  private val inPlace get() = if (direct) childByNativeId(this, liquidPageId(page)) else null

  // React Native lays the three drag pages over one another. ExpoView inherits
  // LinearLayout, whose later layout pass can give the empty previous page the
  // whole width and move the current page outside the host with zero width.
  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    if (!direct) super.onLayout(changed, left, top, right, bottom)
  }

  /**
   * The page a finger is bringing. One with nothing in it is never shown: the page in place stays
   * whole, and takes the touches.
   */
  private val beside: View?
    get() = if (!direct) null
      else liquidBeside(page, dragPage, dragAmount)
        ?.let { childByNativeId(this, liquidPageId(it)) }
        ?.takeIf { it.width > 0 && it.height > 0 }
  private val first = RenderNode("Wave outgoing")
  private val second = RenderNode("Wave incoming")
  private var outgoingPoster: View? = null
  private var incomingPoster: View? = null
  private var animator: ValueAnimator? = null
  private var progress = 1f
  private var touch = .5f

  /** The turn under way with a crossfade, until its cover settles; [following] while it keeps the mix's clock. */
  private var turn: LiquidMix? = null
  private var following = false
  private var turnStart = 0L
  private var heldAt = 0L

  /** The crossfade the next change goes with. Taken away mid-turn (a skip, a seek), the turn ends quickly. */
  var mix: LiquidMixRecord? = null
    set(value) {
      if (field?.startedAt == value?.startedAt) return
      field = value
      if (following) animateReveal(sequence, movingDirection)
    }

  /** Playback isn't running: the crossfade's turn stays where it is. */
  var held = false
    set(value) {
      if (field == value) return
      field = value
      if (!following) return
      if (value) {
        heldAt = AnimationUtils.currentAnimationTimeMillis()
        animator?.pause()
      } else {
        turnStart += AnimationUtils.currentAnimationTimeMillis() - heldAt
        animator?.resume()
      }
    }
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
  // The row is not drawn during a reveal. A tree scroll callback only fires
  // inside a traversal, so it cannot wake us after an idle frame.
  private var observedRow: HorizontalScrollView? = null
  private val wakeOnScroll = View.OnScrollChangeListener { _, x, _, oldX, _ ->
    if (x != oldX) invalidate()
  }

  private fun bindRow(row: HorizontalScrollView?) {
    if (observedRow === row) return
    observedRow?.setOnScrollChangeListener(null)
    observedRow = row
    row?.setOnScrollChangeListener(wakeOnScroll)
  }

  override fun onViewAdded(child: View) {
    super.onViewAdded(child)
    if (isAttachedToWindow && interval > 0) bindRow(scroll)
  }

  override fun onViewRemoved(child: View) {
    super.onViewRemoved(child)
    if (child === observedRow) {
      bindRow(scroll)
      lastScroll = -1
      glide = null
      releasePages()
    }
  }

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
        fromRight = liquidFromRight(lastScroll, x, step, atRest(lastScroll, step), fromRight)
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
    if (isAttachedToWindow && interval > 0) bindRow(scroll)
    observer = if (isAttachedToWindow && interval > 0)
      viewTreeObserver.also { it.addOnScrollChangedListener(moved) } else null
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    observe()
  }

  private fun unobserve() {
    bindRow(null)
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

  override fun onVisibilityAggregated(isVisible: Boolean) {
    super.onVisibilityAggregated(isVisible)
    if (!isVisible && turn != null) stop()
  }

  // A held turn asks for no frames, but the cover under it still steps back.
  override fun onDescendantInvalidated(child: View, target: View) {
    super.onDescendantInvalidated(child, target)
    if (following && held) invalidate()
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
      glide = LiquidGlide(from, to, position, start, velocity, durationMs * animatorScale(context))
      invalidate()
    }
    val before = row.scrollX
    val handled = super.dispatchTouchEvent(event)
    // We draw the posters in place of the row. A dirty child may coalesce
    // further invalidations until it draws again, so wake the host directly.
    if (row.scrollX != before) invalidate()
    if (event.actionMasked == MotionEvent.ACTION_CANCEL && row.scrollX != startOffset) {
      if (ValueAnimator.areAnimatorsEnabled()) row.smoothScrollTo(startOffset, 0)
      else row.scrollTo(startOffset, 0)
    }
    return handled
  }

  private fun releasePages() {
    outgoingPoster = null
    incomingPoster = null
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
    // Leaving a crossfade's turn keeps the speed the liquid had.
    val carried = if (turn != null && axis == movingDirection) speed else 0f
    following = false
    movingDirection = axis
    animator?.removeAllListeners()
    animator?.cancel()
    if (!ValueAnimator.areAnimatorsEnabled() || !isAttachedToWindow ||
      !isShown || windowVisibility != View.VISIBLE || !getGlobalVisibleRect(visibleArea)) {
      finish(token)
      return
    }
    progress = start
    if (!continuing) mix?.let {
      val now = AnimationUtils.currentAnimationTimeMillis()
      turn = LiquidMix.of(now - it.startedAt, it.beatInMs, it.periodMs)
      turnStart = it.startedAt.toLong()
    }
    turn?.takeIf { !continuing }?.let {
      follow(it, token)
      return
    }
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
        speed = (1f - t) * (carried + 6f * t * (1f - start))
        invalidate()
      }
      addListener(object : AnimatorListenerAdapter() {
        override fun onAnimationEnd(animation: Animator) = finish(token)
      })
      start()
    }
  }

  /** The mix's own clock, whatever Android's animation scale: the animator only asks for frames. */
  private fun follow(turn: LiquidMix, token: Int) {
    speed = 0f
    val frames = ValueAnimator.ofFloat(0f, 1f).apply {
      duration = 1000L
      repeatCount = ValueAnimator.INFINITE
      addUpdateListener {
        val at = (AnimationUtils.currentAnimationTimeMillis() - turnStart).toDouble()
        if (at >= turn.endMs || !getGlobalVisibleRect(visibleArea)) {
          it.cancel()
          return@addUpdateListener
        }
        progress = turn.amountAt(at)
        speed = turn.speedAt(at)
        invalidate()
      }
      addListener(object : AnimatorListenerAdapter() {
        override fun onAnimationEnd(animation: Animator) = finish(token)
      })
    }
    animator = frames
    following = true
    frames.start()
    if (held) {
      heldAt = AnimationUtils.currentAnimationTimeMillis()
      frames.pause()
    }
  }

  private fun finish(token: Int) {
    animator = null
    following = false
    turn = null
    progress = 1f
    speed = 0f
    jumpFrom = -1
    releasePages()
    invalidate()
    if (token > 0) onSettled(mapOf("sequence" to token))
  }

  override fun dispatchDraw(canvas: Canvas) {
    if (canvas.isHardwareAccelerated && width > 0 && height > 0 && ValueAnimator.areAnimatorsEnabled()) {
      val from = inPlace?.takeIf { it.width > 0 }
      val to = beside
      if (from != null && to != null) {
        drawPair(canvas, from, to, abs(dragAmount), if (dragAmount < 0f) "right" else "left", dragFocus, dragSpeed)
        return
      }
      if (interval > 0 && drawPager(canvas)) return
      if (!direct && interval == 0.0 && childCount == 2 && progress < 1f) {
        drawPair(canvas, getChildAt(0), getChildAt(1), progress, direction, .5f)
        return
      }
    }
    glide = null
    releasePages()
    val resting = inPlace
    if (resting != null) drawChild(canvas, resting, drawingTime)
    else if (!direct && interval == 0.0 && childCount == 2) drawChild(canvas, getChildAt(1), drawingTime)
    else super.dispatchDraw(canvas)
  }

  // Keep native snap, selection and accessibility authoritative. The lens can
  // finish its smoothstep after the scroll view has already reached its stop.
  private fun glideFrame(position: Float, resting: Boolean): LiquidGlide? {
    val frame = glide ?: return null
    val previousSnap = frame.snapPage
    val active = frame.update(position, resting, SystemClock.uptimeMillis())
    if (previousSnap == null) frame.snapPage?.let { scroll?.scrollTo((it * stride).roundToInt(), 0) }
    if (!active) {
      glide = null
      return null
    }
    // Keep sampling even before the first native offset change.
    postInvalidateOnAnimation()
    return frame
  }

  private fun drawPager(canvas: Canvas): Boolean {
    val row = scroll ?: return false
    val pages = row.getChildAt(0) as? ViewGroup ?: return false
    val step = stride
    if (lastScroll < 0) lastScroll = row.scrollX
    // Progress OverScroller even for non-touch paging (e.g. TalkBack).
    if (glide != null || !atRest(row.scrollX, step)) row.computeScroll()
    val position = row.scrollX / step
    val jump = jumpFrom >= 0
    val resting = atRest(row.scrollX, step)
    val frame = glideFrame(position, resting)
    if (!jump && frame == null && (resting || row.scrollX / step != position)) return false
    val from = frame?.from ?: if (jump) jumpFrom else position.toInt()
    val to = frame?.to ?: if (jump) position.roundToInt() else from + 1
    val a = pages.getChildAt(from) ?: return false
    val b = pages.getChildAt(to) ?: return false
    if (a.width == 0 || b.width == 0) return false
    // Only the resting rail shows neighbours. During a reveal its scrolling
    // content would repeat both posters in the margins of the centred pair.
    val inset = (width - a.width) / 2
    canvas.save()
    canvas.translate(inset.toFloat(), 0f)
    canvas.clipRect(0, 0, a.width, height)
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
    if (a.width <= 0 || b.width <= 0) {
      (if (b.width > 0) b else a).draw(canvas)
      return
    }
    val amount = fraction.coerceIn(0f, 1f)
    if (amount == 0f || amount == 1f) {
      (if (amount == 0f) a else b).draw(canvas)
      return
    }
    // Recap pages are static until the gesture settles. Keep only the two
    // visible GPU layers and replace either one when crossing a page boundary.
    val poster = interval > 0 && a.width < width && height > a.width * 3 / 2
    val w = if (poster) liquidRasterWidth(a.width, height) else a.width
    val h = (height * (w.toFloat() / a.width)).roundToInt().coerceAtLeast(1)
    if (!poster || outgoingPoster !== a || !matches(first, w, h)) {
      record(first, a, w, h, poster)
      outgoingPoster = if (poster) a else null
    }
    if (!poster || incomingPoster !== b || !matches(second, w, h)) {
      record(second, b, if (poster) w else b.width, h, poster)
      incomingPoster = if (poster) b else null
    }
    canvas.save()
    canvas.scale(a.width.toFloat() / w, height.toFloat() / h)
    if (Build.VERSION.SDK_INT >= 33) {
      val effect = shader ?: LiquidShader().also { shader = it }
      effect.draw(canvas, first, second, amount, axis, focus, velocity, keepOutline = turn != null)
    } else {
      // The strips drag a rounded corner's empty pixels in: the still cover shows through them.
      if (turn != null) canvas.drawRenderNode(first)
      lens.draw(canvas, first, second, amount, axis, focus, subtle)
    }
    canvas.restore()
  }

  private fun matches(node: RenderNode, w: Int, h: Int) =
    node.hasDisplayList() && node.width == w && node.height == h

  private fun record(node: RenderNode, page: View, w: Int, h: Int, poster: Boolean) {
    node.setPosition(0, 0, w, h)
    node.setUseCompositingLayer(poster, null)
    val target = node.beginRecording()
    try {
      if (poster) target.scale(w.toFloat() / page.width, h.toFloat() / height)
      page.draw(target)
    } finally {
      node.endRecording()
    }
  }
}
