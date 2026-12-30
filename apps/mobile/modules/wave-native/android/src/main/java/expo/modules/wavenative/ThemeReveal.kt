package expo.modules.wavenative

import android.animation.ValueAnimator
import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Path
import android.view.View
import android.view.ViewGroup
import android.view.animation.DecelerateInterpolator
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.ceil

/** A temporary, in-memory frame of the old theme, uncovered by a circular reveal. */
internal object ThemeReveal {
  private var active: RevealView? = null

  fun start(activity: Activity, xDp: Double, yDp: Double, durationMs: Double): Boolean {
    val decor = activity.window.decorView as? ViewGroup ?: return false
    if (decor.width <= 0 || decor.height <= 0 || durationMs <= 0) return false
    // A new tap interrupts the previous reveal. Showing the current UI immediately is the
    // static fallback; snapshotting the old overlay would replay an obsolete theme.
    if (active != null) {
      active?.finish()
      active = null
      return false
    }
    val bitmap = try {
      Bitmap.createBitmap(decor.width, decor.height, Bitmap.Config.ARGB_8888).also {
        decor.draw(Canvas(it))
      }
    } catch (_: RuntimeException) {
      return false
    }
    val density = activity.resources.displayMetrics.density
    lateinit var reveal: RevealView
    reveal = RevealView(activity, bitmap, xDp.toFloat() * density, yDp.toFloat() * density) {
      if (active === reveal) active = null
    }
    active = reveal
    try {
      decor.addView(
        reveal,
        ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
      )
    } catch (_: RuntimeException) {
      reveal.finish()
      return false
    }
    // Let React Native commit the new CSS variables before the first old-frame pixel is removed.
    reveal.postOnAnimation {
      reveal.postOnAnimation {
        if (active === reveal) {
          try {
            reveal.animateFor(durationMs.toLong())
          } catch (_: RuntimeException) {
            reveal.finish()
          }
        }
      }
    }
    return true
  }

  private class RevealView(
    activity: Activity,
    private val frame: Bitmap,
    private val originX: Float,
    private val originY: Float,
    private val onFinish: () -> Unit,
  ) : View(activity) {
    private var radius = 0f
    private var animator: ValueAnimator? = null
    private var finished = false

    init {
      isClickable = false
      isFocusable = false
      importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
      setLayerType(LAYER_TYPE_HARDWARE, null)
    }

    override fun onDraw(canvas: Canvas) {
      super.onDraw(canvas)
      val outside = Path().apply {
        addCircle(originX, originY, radius, Path.Direction.CW)
      }
      canvas.save()
      canvas.clipOutPath(outside)
      canvas.drawBitmap(frame, 0f, 0f, null)
      canvas.restore()
    }

    fun animateFor(duration: Long) {
      val farX = max(originX, width - originX)
      val farY = max(originY, height - originY)
      val end = ceil(hypot(farX.toDouble(), farY.toDouble())).toFloat()
      animator = ValueAnimator.ofFloat(0f, end).apply {
        this.duration = duration
        interpolator = DecelerateInterpolator()
        addUpdateListener {
          radius = it.animatedValue as Float
          invalidate()
        }
        addListener(object : android.animation.AnimatorListenerAdapter() {
          override fun onAnimationEnd(animation: android.animation.Animator) {
            finish()
          }
        })
        start()
      }
    }

    fun finish() {
      if (finished) return
      finished = true
      animator?.cancel()
      animator = null
      (parent as? ViewGroup)?.removeView(this)
      if (!frame.isRecycled) frame.recycle()
      onFinish()
    }

    override fun onDetachedFromWindow() {
      finish()
      super.onDetachedFromWindow()
    }
  }
}
