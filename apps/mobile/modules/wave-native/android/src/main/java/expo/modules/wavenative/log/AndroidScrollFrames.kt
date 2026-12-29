package expo.modules.wavenative.log

import android.app.Activity
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.view.FrameMetrics
import android.view.ViewTreeObserver
import android.view.Window
import java.util.concurrent.ConcurrentLinkedQueue

/** One drag and its fling. The view tree only stamps movement. Frame work stays off main. */
class AndroidScrollFrames(private val activity: () -> Activity?) {
  private val main = Handler(Looper.getMainLooper())
  private var thread: HandlerThread? = null
  private var active: Int? = null
  private var detach: (() -> Unit)? = null
  @Volatile private var readings = ConcurrentLinkedQueue<Map<String, Any>>()

  fun begin(id: Int, screen: String, tag: Int) {
    val windowReadings = readings
    main.post {
      finish()
      val window = activity()?.window ?: return@post
      val view = window.findViewById<android.view.View>(tag) ?: return@post
      val hz = view.display?.refreshRate ?: return@post
      if (hz <= 0 || !view.isShown) return@post
      val worker = thread ?: HandlerThread("wave-scroll").also { it.start(); thread = it }
      val handler = Handler(worker.looper)
      val scroll = ScrollFrames(1000.0 / hz)
      val moves = ConcurrentLinkedQueue<Long>()
      var x = view.scrollX
      var y = view.scrollY
      val observer = view.viewTreeObserver
      val motion = ViewTreeObserver.OnScrollChangedListener {
        if (x != view.scrollX || y != view.scrollY) {
          x = view.scrollX
          y = view.scrollY
          moves.add(System.nanoTime())
        }
      }
      var incomplete = false
      val listener = Window.OnFrameMetricsAvailableListener { _, frame, dropped ->
        if (dropped > 0) incomplete = true
        val start = frame.getMetric(FrameMetrics.INTENDED_VSYNC_TIMESTAMP)
        val end = start + frame.getMetric(FrameMetrics.TOTAL_DURATION)
        // A scroll change runs in traversal, before the render thread finishes the frame.
        var moved = false
        while ((moves.peek() ?: Long.MAX_VALUE) <= end) {
          if (moves.remove() >= start) moved = true
        }
        if (moved) scroll.frame(start / 1e6, end / 1e6)
      }
      if (runCatching { window.addOnFrameMetricsAvailableListener(listener, handler) }.isFailure) return@post
      observer.addOnScrollChangedListener(motion)
      active = id
      detach = {
        if (observer.isAlive) observer.removeOnScrollChangedListener(motion)
        runCatching { window.removeOnFrameMetricsAvailableListener(listener) }
        handler.post {
          if (!incomplete) scroll.rate()?.let {
            windowReadings.add(mapOf("screen" to screen, "lostMsPerSecond" to it))
          }
        }
      }
    }
  }

  private fun finish() {
    detach?.invoke()
    detach = null
    active = null
  }

  fun stop(id: Int? = null) {
    main.post { if (id == null || active == id) finish() }
  }

  /** An unfinished scroll stays counted only. Its late result cannot enter the next window. */
  fun take(): List<Map<String, Any>> {
    val completed = readings
    readings = ConcurrentLinkedQueue()
    return completed.toList()
  }

  fun dispose() {
    main.post {
      finish()
      thread?.quitSafely()
      thread = null
    }
  }
}
