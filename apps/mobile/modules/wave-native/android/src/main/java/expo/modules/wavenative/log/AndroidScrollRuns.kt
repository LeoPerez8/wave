package expo.modules.wavenative.log

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.view.Choreographer
import android.view.View
import android.view.ViewTreeObserver
import android.view.animation.AnimationUtils

/**
 * [ScrollRuns] on the activity's window (#2874). Android already tells a window once per frame that
 * something in it scrolled, whatever the list is made of, so no list and no screen is touched. Each
 * of those frames asks for the time of the next one, with one callback object used over and over.
 * With nothing moving, nothing runs: no frame callback, timer or thread. It counts the UI thread's
 * frames alone: a frame the GPU finished late, or a row still blank, isn't seen.
 */
class AndroidScrollRuns(
  private val activity: () -> Activity?,
  intervalMs: () -> Double,
) {
  private val main = Handler(Looper.getMainLooper())
  private val runs = ScrollRuns(intervalMs)
  private var watched: View? = null
  private var wanted = false
  private var asked = false

  private val frame = Choreographer.FrameCallback { nanos ->
    asked = false
    runs.frame(nanos / 1_000_000.0)
  }

  // Called while the frame draws, with the frame's own time.
  private val scrolled = ViewTreeObserver.OnScrollChangedListener {
    runs.moved(AnimationUtils.currentAnimationTimeMillis().toDouble())
    if (!asked) {
      asked = true
      Choreographer.getInstance().postFrameCallback(frame)
    }
  }

  /** JS reads the runs: watch from now on. */
  fun start() {
    main.post {
      wanted = true
      watch()
    }
  }

  /** On main: the activity is in front, maybe a new one. */
  fun foreground() {
    if (wanted) watch()
  }

  /** On main: Wave left the screen. */
  fun background() = runs.end()

  fun take(): DoubleArray = runs.take()

  fun dispose() {
    main.post {
      wanted = false
      unwatch()
      Choreographer.getInstance().removeFrameCallback(frame)
      asked = false
    }
  }

  private fun watch() {
    val view = activity()?.window?.decorView ?: return
    if (view === watched) return
    unwatch()
    view.viewTreeObserver.addOnScrollChangedListener(scrolled)
    watched = view
  }

  private fun unwatch() {
    watched?.viewTreeObserver?.takeIf { it.isAlive }?.removeOnScrollChangedListener(scrolled)
    watched = null
  }
}
