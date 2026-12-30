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
import android.os.Handler
import android.os.HandlerThread
import android.view.PixelCopy
import android.view.View
import android.view.ViewGroup
import android.view.animation.AccelerateDecelerateInterpolator
import android.view.animation.DecelerateInterpolator
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.ceil
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.roundToLong

/**
 * A change of the app's colours: a still frame of the old ones over the app, which gives way to the
 * live app in the new ones. It spreads as a circle from a touch, or grows out of a Look's card and
 * goes back into it. The frame covers the app until [play], once JS has the new colours drawn.
 */
internal object ThemeReveal {
  /** A [play] that never comes doesn't leave the old frame over the app. */
  private const val PLAY_WITHIN_MS = 500L
  private const val COPY_WITHIN_MS = 150L

  private var active: RevealView? = null
  private val copies by lazy { Handler(HandlerThread("wave-reveal").apply { start() }.looper) }

  fun fromPoint(activity: Activity, xDp: Double, yDp: Double, durationMs: Double): Boolean {
    val density = activity.resources.displayMetrics.density
    return start(activity, durationMs) { frame, _ ->
      Spread(frame, xDp.toFloat() * density, yDp.toFloat() * density)
    }
  }

  /** [opening]: the new colours grow out of [card]; else the old ones shrink into it. */
  fun fromCard(activity: Activity, card: RevealCard, opening: Boolean, durationMs: Double): Boolean {
    val density = activity.resources.displayMetrics.density
    val place = card.scaled(density)
    return start(activity, durationMs) { frame, before ->
      val turned = (before as? CardGrowth)?.takeIf { it.opening != opening && it.card.near(place, TURN_SLOP_DP * density) }
      if (turned != null) CardGrowth(frame, turned.card, opening, turned.at, turned.takePicture())
      else CardGrowth(frame, place, opening, if (opening) 0f else 1f, picture(frame, place))
    }
  }

  /** The new colours are drawn: let them show. */
  fun play() {
    active?.play()
  }

  private fun start(activity: Activity, durationMs: Double, shape: (Bitmap, Shape?) -> Shape): Boolean {
    val decor = activity.window.decorView as? ViewGroup ?: return false
    if (decor.width <= 0 || decor.height <= 0 || durationMs <= 0) return false
    // The copy has a running reveal in it as it stands, so the next one goes on from there.
    val frame = copyWindow(activity, decor.width, decor.height)
    val before = active
    if (frame == null) {
      before?.finish()
      return false
    }
    val reveal = RevealView(activity, shape(frame, before?.shape), durationMs) {
      if (active === it) active = null
    }
    before?.finish()
    active = reveal
    return try {
      decor.addView(
        reveal,
        ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
      )
      reveal.postDelayed({ reveal.play() }, PLAY_WITHIN_MS)
      true
    } catch (_: RuntimeException) {
      reveal.finish()
      false
    }
  }

  /** The window as last drawn, glass and hardware pictures included, which a software draw can't do. */
  private fun copyWindow(activity: Activity, width: Int, height: Int): Bitmap? =
    try {
      val frame = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
      val done = CountDownLatch(1)
      var result = PixelCopy.ERROR_UNKNOWN
      PixelCopy.request(activity.window, frame, {
        result = it
        done.countDown()
      }, copies)
      if (done.await(COPY_WITHIN_MS, TimeUnit.MILLISECONDS) && result == PixelCopy.SUCCESS) frame else null
    } catch (_: RuntimeException) {
      null
    } catch (_: OutOfMemoryError) {
      null
    }

  /** The card alone, cut out of [frame]; null when none of it is on screen. */
  private fun picture(frame: Bitmap, card: RevealCard): Bitmap? {
    val width = card.width.toInt()
    val height = card.height.toInt()
    if (width <= 0 || height <= 0) return null
    return try {
      Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).also {
        Canvas(it).drawBitmap(frame, -card.left, -card.top, null)
      }
    } catch (_: RuntimeException) {
      null
    }
  }

  private const val TURN_SLOP_DP = 12f

  /** What a reveal draws over the live app, at a place from [at] to [end]. */
  private abstract class Shape(protected val frame: Bitmap, var at: Float, val end: Float) {
    abstract val easing: TimeInterpolator
    abstract fun draw(canvas: Canvas)
    open fun release() = frame.recycle()
    fun drawWhole(canvas: Canvas) = canvas.drawBitmap(frame, 0f, 0f, null)
  }

  private class Spread(frame: Bitmap, private val x: Float, private val y: Float) : Shape(frame, 0f, 1f) {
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
    frame: Bitmap,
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
      if (playing || finished) return
      playing = true
      // The frame after React Native mounts what JS committed.
      postOnAnimation { postOnAnimation { animateNow() } }
    }

    private fun animateNow() {
      if (finished) return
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
