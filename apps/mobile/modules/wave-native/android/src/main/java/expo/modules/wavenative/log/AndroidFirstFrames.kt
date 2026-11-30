package expo.modules.wavenative.log

import android.app.Activity
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import android.view.FrameMetrics
import android.view.Window

/**
 * [FirstFrames] on Android's FrameMetrics for the activity's window (#1569). The listener is
 * attached on main when a navigation starts, so it already sees the commit's frame, and detached
 * once nothing waits and that navigation's time is up: nothing listens at rest.
 */
class AndroidFirstFrames(
  private val activity: () -> Activity?,
  report: (id: Int, drawnAtMs: Double?) -> Unit,
) {
  private val main = Handler(Looper.getMainLooper())
  private val lock = Any()
  private val frames = FirstFrames(report)
  private var thread: HandlerThread? = null
  private var metrics: Handler? = null
  private var attached: Pair<Window, Window.OnFrameMetricsAvailableListener>? = null
  /** Until when (SystemClock.uptimeMillis) the listener stays without anything waiting. */
  @Volatile private var armedUntil = 0L

  /** A navigation started: watch frames from now, so its commit's frame is seen. */
  fun prepare() {
    armedUntil = SystemClock.uptimeMillis() + FirstFrames.WAIT_MS * 2
    main.post(::attach)
  }

  /**
   * [id]'s commit was stamped at [stampMs] (performance.now()'s clock), or, with [sinceMs], asked
   * about then for a step begun at [sinceMs]: report its first frame ([FirstFrames.await]).
   */
  fun await(id: Int, stampMs: Double, sinceMs: Double? = null) {
    synchronized(lock) { frames.await(id, stampMs, sinceMs) }
    expireLater(id)
  }

  /** The UI thread made [id]'s switch at [startedMs]: report its first frame ([FirstFrames.awaitBegun]). */
  fun awaitBegun(id: Int, startedMs: Double) {
    synchronized(lock) { frames.awaitBegun(id, startedMs) }
    expireLater(id)
  }

  private fun expireLater(id: Int) {
    armedUntil = maxOf(armedUntil, SystemClock.uptimeMillis() + FirstFrames.WAIT_MS)
    main.post(::attach)
    main.postDelayed({
      synchronized(lock) { frames.expire(id) }
      detachIfIdle()
    }, FirstFrames.WAIT_MS)
  }

  /**
   * Fabric scheduled a commit's mount (`didScheduleMountItems`, on the JS thread in Fabric's push
   * model). Kept only while a navigation is timed; one on the UI thread (a synchronous render)
   * mounts inside a frame already begun, so it isn't a commit to count from.
   */
  fun scheduled() {
    if (SystemClock.uptimeMillis() > armedUntil || Looper.myLooper() == Looper.getMainLooper()) return
    val at = System.nanoTime() / 1_000_000.0
    synchronized(lock) { frames.scheduled(at) }
  }

  /** Wave left the screen. */
  fun background() {
    synchronized(lock) { frames.clear() }
    armedUntil = 0L
    main.post(::detach)
  }

  /** The runtime is going: Wave left, and the listener's thread ends. */
  fun dispose() {
    background()
    main.post {
      thread?.quitSafely()
      thread = null
      metrics = null
    }
  }

  private fun attach() {
    if (attached != null) return
    val window = activity()?.window ?: return
    val looper = thread?.looper ?: HandlerThread("wave-first-frames").also {
      it.start()
      thread = it
    }.looper
    val handler = metrics ?: Handler(looper).also { metrics = it }
    val listener = Window.OnFrameMetricsAvailableListener { _, frame, _ ->
      // On System.nanoTime's clock, as JS's performance.now(). The UI thread began the frame once
      // it answered the vsync (the unknown delay); the frame finished at the total duration.
      val vsync = frame.getMetric(FrameMetrics.INTENDED_VSYNC_TIMESTAMP)
      val began = vsync + frame.getMetric(FrameMetrics.UNKNOWN_DELAY_DURATION)
      val total = frame.getMetric(FrameMetrics.TOTAL_DURATION)
      synchronized(lock) { frames.frame(began / 1_000_000.0, (vsync + total) / 1_000_000.0) }
      detachIfIdle()
    }
    runCatching { window.addOnFrameMetricsAvailableListener(listener, handler) }
      .onSuccess { attached = window to listener }
  }

  private fun detachIfIdle() {
    val idle = synchronized(lock) { frames.idle }
    if (idle && SystemClock.uptimeMillis() > armedUntil) main.post {
      if (synchronized(lock) { frames.idle } && SystemClock.uptimeMillis() > armedUntil) detach()
    }
  }

  private fun detach() {
    val (window, listener) = attached ?: return
    attached = null
    runCatching { window.removeOnFrameMetricsAvailableListener(listener) }
  }
}
