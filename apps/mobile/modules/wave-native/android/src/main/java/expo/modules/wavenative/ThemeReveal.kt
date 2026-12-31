package expo.modules.wavenative

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.TimeInterpolator
import android.animation.ValueAnimator
import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import android.view.PixelCopy
import android.view.View
import android.view.ViewGroup
import android.view.animation.AccelerateDecelerateInterpolator
import android.view.animation.DecelerateInterpolator
import kotlin.math.ceil
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.roundToInt
import kotlin.math.roundToLong

/**
 * A change of the app's colours: a still frame of the old ones over the app, which gives way to the
 * live app in the new ones. It spreads as a circle from a touch, or grows out of a Look's card and
 * goes back into it. The frame covers the app until [play], once JS has the new colours drawn. The
 * window is copied off the main thread; a copy or colours that come late make it a plain change.
 */
internal object ThemeReveal {
  private const val PLAY_WITHIN_MS = 250L
  /** JS changes the colours at 50 ms: a copy shown after that would bring the old ones back. */
  private const val COPY_WITHIN_MS = 40L

  /** The side of a copy on a phone too slow for a whole one: a quarter of the pixels to read. */
  private const val SMALLER = 0.5f

  /** Set once a whole copy came late: the next ones are smaller, drawn up to the window's size. */
  @Volatile private var slow = false
  private var active: RevealView? = null
  private var asked = 0
  private val main = Handler(Looper.getMainLooper())
  private val copies by lazy { Handler(HandlerThread("wave-reveal").apply { start() }.looper) }

  fun fromPoint(activity: Activity, xDp: Double, yDp: Double, durationMs: Double, held: (Boolean) -> Unit) {
    val density = activity.resources.displayMetrics.density
    start(activity, durationMs, held) { frame, _ ->
      Spread(frame, xDp.toFloat() * density, yDp.toFloat() * density)
    }
  }

  /** [opening]: the new colours grow out of [card]; else the old ones shrink into it. */
  fun fromCard(
    activity: Activity,
    card: RevealCard,
    opening: Boolean,
    durationMs: Double,
    held: (Boolean) -> Unit,
  ) {
    val density = activity.resources.displayMetrics.density
    val place = card.scaled(density)
    start(activity, durationMs, held) { frame, before ->
      val turned = (before as? CardGrowth)?.takeIf { it.opening != opening && it.card.near(place, TURN_SLOP_DP * density) }
      if (turned != null) CardGrowth(frame, turned.card, opening, turned.at, turned.takePicture())
      else CardGrowth(frame, place, opening, if (opening) 0f else 1f, picture(frame, place))
    }
  }

  /** The new colours are drawn: let them show. */
  fun play() {
    active?.play()
  }

  /** Tells [held] whether the old frame now covers the app. */
  private fun start(
    activity: Activity,
    durationMs: Double,
    held: (Boolean) -> Unit,
    shape: (Frame, Shape?) -> Shape,
  ) {
    val decor = activity.window.decorView as? ViewGroup ?: return held(false)
    if (decor.width <= 0 || decor.height <= 0 || durationMs <= 0) return held(false)
    val request = ++asked
    val since = SystemClock.uptimeMillis()
    // The copy has a running reveal in it as it stands, so the next one goes on from there.
    active?.hold()
    copyWindow(activity, decor.width, decor.height) { frame ->
      if (request != asked) {
        frame?.release()
        return@copyWindow held(false)
      }
      val before = active
      if (frame == null || SystemClock.uptimeMillis() - since > COPY_WITHIN_MS || !decor.isAttachedToWindow) {
        frame?.release()
        before?.finish()
        return@copyWindow held(false)
      }
      held(cover(decor, RevealView(activity, shape(frame, before?.shape), durationMs) {
        if (active === it) active = null
      }, before))
    }
  }

  private fun cover(decor: ViewGroup, reveal: RevealView, before: RevealView?): Boolean {
    before?.finish()
    active = reveal
    return try {
      decor.addView(
        reveal,
        ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
      )
      reveal.postDelayed({ reveal.giveUp() }, PLAY_WITHIN_MS)
      true
    } catch (_: RuntimeException) {
      reveal.finish()
      false
    }
  }

  /**
   * The window as last drawn, glass and hardware pictures included, which a software draw can't do.
   * Asked for on [copies] because the request itself blocks its thread before Android 14.
   */
  private fun copyWindow(activity: Activity, width: Int, height: Int, done: (Frame?) -> Unit) {
    val window = activity.window
    copies.post {
      try {
        val since = SystemClock.uptimeMillis()
        val side = if (slow) SMALLER else 1f
        val pixels = Bitmap.createBitmap(
          (width * side).roundToInt().coerceAtLeast(1),
          (height * side).roundToInt().coerceAtLeast(1),
          Bitmap.Config.ARGB_8888,
        )
        PixelCopy.request(window, pixels, { result ->
          if (SystemClock.uptimeMillis() - since > COPY_WITHIN_MS) slow = true
          if (result == PixelCopy.SUCCESS) pixels.prepareToDraw() else pixels.recycle()
          main.post { done(if (result == PixelCopy.SUCCESS) Frame(pixels, width, height) else null) }
        }, copies)
      } catch (_: RuntimeException) {
        main.post { done(null) }
      } catch (_: OutOfMemoryError) {
        main.post { done(null) }
      }
    }
  }

  /** The card alone, cut out of [frame]; null when none of it is on screen. */
  private fun picture(frame: Frame, card: RevealCard): Bitmap? {
    val width = card.width.toInt()
    val height = card.height.toInt()
    if (width <= 0 || height <= 0) return null
    return try {
      Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).also {
        frame.draw(Canvas(it), -card.left, -card.top)
      }
    } catch (_: RuntimeException) {
      null
    }
  }

  private const val TURN_SLOP_DP = 12f

  /** The window as it was, [width] by [height], whatever size its [pixels] were copied at. */
  private class Frame(private val pixels: Bitmap, val width: Int, val height: Int) {
    private val paint = Paint(Paint.FILTER_BITMAP_FLAG)
    private val place = RectF()

    fun draw(canvas: Canvas, left: Float = 0f, top: Float = 0f) {
      place.set(left, top, left + width, top + height)
      canvas.drawBitmap(pixels, null, place, paint)
    }

    fun release() = pixels.recycle()
  }

  /** What a reveal draws over the live app, at a place from [at] to [end]. */
  private abstract class Shape(protected val frame: Frame, var at: Float, val end: Float) {
    abstract val easing: TimeInterpolator
    abstract fun draw(canvas: Canvas)
    open fun release() = frame.release()
    fun drawWhole(canvas: Canvas) = frame.draw(canvas)
  }

  private class Spread(frame: Frame, private val x: Float, private val y: Float) : Shape(frame, 0f, 1f) {
    override val easing = DecelerateInterpolator()
    private val reach = ceil(
      hypot(max(x, frame.width - x).toDouble(), max(y, frame.height - y).toDouble()),
    ).toFloat()
    private val hole = Path()

    override fun draw(canvas: Canvas) {
      hole.rewind()
      hole.addCircle(x, y, reach * at, Path.Direction.CW)
      canvas.save()
      canvas.clipOutPath(hole)
      drawWhole(canvas)
      canvas.restore()
    }
  }

  private class CardGrowth(
    frame: Frame,
    val card: RevealCard,
    val opening: Boolean,
    from: Float,
    private var picture: Bitmap?,
  ) : Shape(frame, from, if (opening) 1f else 0f) {
    override val easing = AccelerateDecelerateInterpolator()
    private val edge = Path()
    private val place = Matrix()
    private val paint = Paint(Paint.FILTER_BITMAP_FLAG)

    fun takePicture(): Bitmap? = picture.also { picture = null }

    override fun draw(canvas: Canvas) {
      val now = card.grown(at, frame.width.toFloat(), frame.height.toFloat())
      edge.rewind()
      edge.addRoundRect(now.left, now.top, now.right, now.bottom, now.radius, now.radius, Path.Direction.CW)
      canvas.save()
      if (opening) canvas.clipOutPath(edge) else canvas.clipPath(edge)
      drawWhole(canvas)
      canvas.restore()
      val shown = picture ?: return
      val alpha = RevealCard.pictureAlpha(at)
      if (alpha <= 0f) return
      val scale = now.width / card.width
      place.setScale(scale, scale)
      place.postTranslate(now.left, now.top)
      paint.alpha = (alpha * 255).toInt()
      canvas.save()
      canvas.clipPath(edge)
      canvas.drawBitmap(shown, place, paint)
      canvas.restore()
    }

    override fun release() {
      super.release()
      picture?.recycle()
      picture = null
    }
  }

  private class RevealView(
    activity: Activity,
    val shape: Shape,
    private val durationMs: Double,
    private val onFinish: (RevealView) -> Unit,
  ) : View(activity) {
    private var animator: ValueAnimator? = null
    private var playing = false
    private var held = false
    private var finished = false

    init {
      isClickable = false
      isFocusable = false
      importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    override fun onDraw(canvas: Canvas) {
      super.onDraw(canvas)
      if (finished) return
      if (animator == null) shape.drawWhole(canvas) else shape.draw(canvas)
    }

    fun play() {
      if (playing || held || finished) return
      playing = true
      // The frame after React Native mounts what JS committed.
      postOnAnimation { postOnAnimation { animateNow() } }
    }

    /** Stands still while the next reveal copies the window. */
    fun hold() {
      held = true
      animator?.pause()
    }

    /** The new colours didn't come in time: the old ones make way for them at once. */
    fun giveUp() {
      if (!playing) finish()
    }

    private fun animateNow() {
      if (held || finished) return
      val from = shape.at
      animator = ValueAnimator.ofFloat(from, shape.end).apply {
        duration = (durationMs * kotlin.math.abs(shape.end - from)).roundToLong()
        interpolator = shape.easing
        addUpdateListener {
          shape.at = it.animatedValue as Float
          invalidate()
        }
        addListener(object : AnimatorListenerAdapter() {
          override fun onAnimationEnd(animation: Animator) = finish()
        })
        start()
      }
    }

    fun finish() {
      if (finished) return
      finished = true
      animator?.cancel()
      (parent as? ViewGroup)?.removeView(this)
      shape.release()
      onFinish(this)
    }

    override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
      super.onSizeChanged(width, height, oldWidth, oldHeight)
      // Turned or resized: the still frame no longer fits what's under it.
      if (oldWidth > 0 && oldHeight > 0) post { finish() }
    }

    override fun onDetachedFromWindow() {
      finish()
      super.onDetachedFromWindow()
    }
  }
}
