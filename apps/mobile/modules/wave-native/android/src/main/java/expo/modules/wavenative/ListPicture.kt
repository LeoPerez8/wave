package expo.modules.wavenative

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.drawable.Drawable
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.view.Choreographer
import android.view.PixelCopy
import android.view.View
import android.view.ViewGroup
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.roundToInt

/**
 * A still picture of a list over it, for the list to take another order underneath: however long
 * its rows take to be mounted and its jump to land, what was on screen stays there, whole. Then the
 * picture fades over what is drawn by then.
 *
 * It stands in the list's own overlay, so a card over the list stays over the picture too, and it
 * takes no touch. The copy is made off the main thread.
 */
internal object ListPicture {
  /** A copy slower than this isn't shown: the list may have changed by then. */
  private const val COPY_WITHIN_MS = 400L
  /** The longest a picture stands with nobody asking for its end. */
  private const val STANDS_AT_MOST_MS = 6000L

  private class Copying(val list: ViewGroup) {
    val asking = mutableListOf<(Boolean) -> Unit>()
  }

  private var copying: Copying? = null
  private var standing: Standing? = null
  private val main = Handler(Looper.getMainLooper())
  private val copies by lazy { Handler(HandlerThread("wave-list-picture").apply { start() }.looper) }

  /** Tells [covered] whether a picture of [list] now stands over it. */
  fun cover(activity: Activity, list: ViewGroup, covered: (Boolean) -> Unit) {
    if (standing?.let { it.list === list && !it.fading } == true) return covered(true)
    copying?.let {
      if (it.list === list) {
        it.asking += covered
        return
      }
      answer(it, false)
    }
    val rect = place(list)
    if (rect == null) {
      standing?.finish()
      return covered(false)
    }
    // Still fading from the change before: the copy has it as it stands, and goes on from there.
    standing?.pause()
    val copy = Copying(list).also { it.asking += covered }
    copying = copy
    main.postDelayed({ answer(copy, false) }, COPY_WITHIN_MS)
    // The list has just been told to stop scrolling: the frame that shows it has to be drawn first.
    list.postOnAnimation {
      list.postOnAnimation {
        if (copying === copy) {
          take(activity, rect) { pixels ->
            if (copying !== copy) pixels?.recycle()
            else if (pixels == null || place(list) != rect) {
              pixels?.recycle()
              answer(copy, false)
            } else {
              standing?.finish()
              standing = Standing(list, pixels, STANDS_AT_MOST_MS) { if (standing === it) standing = null }
              answer(copy, true)
            }
          }
        }
      }
    }
  }

  /** Fades the picture over [durationMs] once what was mounted by now is drawn; 0 takes it away. */
  fun uncover(durationMs: Double, gone: () -> Unit) {
    copying?.let { answer(it, false) }
    standing?.fade(durationMs, gone) ?: gone()
  }

  private fun answer(copy: Copying, covered: Boolean) {
    if (copying !== copy) return
    copying = null
    // The one before was held for the copy, which didn't come.
    if (!covered) standing?.finish()
    copy.asking.forEach { it(covered) }
  }

  /** Where [list] is in the window; null when it isn't all there to be copied. */
  private fun place(list: ViewGroup): Rect? {
    if (!list.isAttachedToWindow || list.width <= 0 || list.height <= 0) return null
    val at = IntArray(2).also(list::getLocationInWindow)
    val rect = Rect(at[0], at[1], at[0] + list.width, at[1] + list.height)
    val window = list.rootView
    return rect.takeIf { Rect(0, 0, window.width, window.height).contains(it) }
  }

  private fun take(activity: Activity, rect: Rect, done: (Bitmap?) -> Unit) {
    val window = activity.window
    copies.post {
      try {
        val pixels = Bitmap.createBitmap(rect.width(), rect.height(), Bitmap.Config.ARGB_8888)
        PixelCopy.request(window, rect, pixels, { result ->
          val copied = result == PixelCopy.SUCCESS
          if (copied) pixels.prepareToDraw() else pixels.recycle()
          main.post { done(pixels.takeIf { copied }) }
        }, copies)
      } catch (_: RuntimeException) {
        main.post { done(null) }
      } catch (_: OutOfMemoryError) {
        main.post { done(null) }
      }
    }
  }

  /** A picture on show. */
  internal class Standing(
    val list: ViewGroup,
    pixels: Bitmap,
    longestMs: Long,
    private val onFinish: (Standing) -> Unit,
  ) : View.OnAttachStateChangeListener, View.OnLayoutChangeListener {
    private val picture = Pixels(pixels).apply { setBounds(0, 0, list.width, list.height) }
    private val limit = Runnable { finish() }
    private var fade: ListPictureFade? = null
    private var paused = false
    private var finished = false
    private val gone = mutableListOf<() -> Unit>()

    val fading get() = fade != null
    val alpha get() = picture.alpha

    init {
      list.overlay.add(picture)
      list.addOnAttachStateChangeListener(this)
      list.addOnLayoutChangeListener(this)
      list.postDelayed(limit, longestMs)
    }

    fun fade(durationMs: Double, done: () -> Unit) {
      if (finished) return done()
      gone += done
      if (durationMs <= 0) return finish()
      if (fade != null) return
      val clock = ListPictureFade(durationMs)
      fade = clock
      Choreographer.getInstance().postFrameCallback(object : Choreographer.FrameCallback {
        override fun doFrame(now: Long) {
          if (finished || paused) return
          val shows = clock.at(now / 1_000_000.0)
          if (shows <= 0f) return finish()
          picture.alpha = (shows * 255).roundToInt()
          Choreographer.getInstance().postFrameCallback(this)
        }
      })
    }

    /** Holds it as it stands, while the next one is copied. */
    fun pause() {
      paused = true
    }

    fun finish() {
      if (finished) return
      finished = true
      list.removeCallbacks(limit)
      list.removeOnAttachStateChangeListener(this)
      list.removeOnLayoutChangeListener(this)
      list.overlay.remove(picture)
      picture.release()
      onFinish(this)
      gone.forEach { it() }
    }

    override fun onViewAttachedToWindow(view: View) = Unit

    override fun onViewDetachedFromWindow(view: View) = finish()

    // Turned or resized, the picture no longer fits. The overlay isn't changed during a layout.
    override fun onLayoutChange(
      view: View, left: Int, top: Int, right: Int, bottom: Int,
      oldLeft: Int, oldTop: Int, oldRight: Int, oldBottom: Int,
    ) {
      if (right - left != oldRight - oldLeft || bottom - top != oldBottom - oldTop) main.post { finish() }
    }
  }

  private class Pixels(private val bitmap: Bitmap) : Drawable() {
    private val paint = Paint()
    private var shows = 255

    override fun draw(canvas: Canvas) {
      if (!bitmap.isRecycled) canvas.drawBitmap(bitmap, null, bounds, paint)
    }

    override fun setAlpha(alpha: Int) {
      if (shows == alpha) return
      shows = alpha
      paint.alpha = alpha
      invalidateSelf()
    }

    override fun getAlpha(): Int = shows

    override fun setColorFilter(filter: ColorFilter?) {
      paint.colorFilter = filter
    }

    @Deprecated("Deprecated in Java")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT

    fun release() = bitmap.recycle()
  }
}

/**
 * How much of the picture shows, frame by frame. It stands whole for the frame that mounts what
 * changed under it and the one after, by which that is drawn. From there a frame never takes it
 * further than [LONGEST_STEP_MS], however late it comes: a stall makes the fade longer, and never
 * ends it unseen.
 */
internal class ListPictureFade(private val durationMs: Double) {
  private var frames = 0
  private var last = 0.0
  private var played = 0.0

  /** At the frame of [nowMs]. */
  fun at(nowMs: Double): Float {
    if (++frames > WHOLE_FRAMES) played += (nowMs - last).coerceIn(0.0, LONGEST_STEP_MS)
    last = nowMs
    val share = (played / durationMs).coerceAtMost(1.0)
    // Slow at both ends.
    return ((1 + cos(PI * share)) / 2).toFloat()
  }

  private companion object {
    const val WHOLE_FRAMES = 2
    const val LONGEST_STEP_MS = 34.0
  }
}
