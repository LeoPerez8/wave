package expo.modules.wavenative.log

import android.app.Activity
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.view.FrameMetrics
import android.view.MotionEvent
import android.view.View
import android.view.Window
import java.util.concurrent.ConcurrentLinkedQueue

/** One drag and its fling. The view tree only stamps movement. Frame work stays off main. */
class AndroidScrollFrames(private val activity: () -> Activity?) {
  private val main = Handler(Looper.getMainLooper())
  private var thread: HandlerThread? = null
  private var active: Int? = null
  private var detach: (() -> Unit)? = null
  @Volatile private var readings = ConcurrentLinkedQueue<Map<String, Any>>()

  fun begin(id: Int, tag: Int) {
    val windowReadings = readings
    main.post {
      finish()
      val window = activity()?.window ?: return@post
      val view = window.findViewById<View>(tag) ?: return@post
      val hz = view.display?.refreshRate ?: return@post
      if (hz <= 0 || !view.isShown) return@post
      val worker = thread ?: HandlerThread("wave-scroll").also { it.start(); thread = it }
      val handler = Handler(worker.looper)
      val scroll = ScrollFrames(1000.0 / hz)
      val moves = ConcurrentLinkedQueue<Long>()
      var incomplete = false
      val listener = Window.OnFrameMetricsAvailableListener { _, frame, dropped ->
        if (dropped > 0) incomplete = true
        val start = frame.getMetric(FrameMetrics.INTENDED_VSYNC_TIMESTAMP)
        val end = start + frame.getMetric(FrameMetrics.TOTAL_DURATION)
        // The render thread may still be finishing an earlier frame during the next
        // traversal. Only consume movement through this frame's handoff to RenderThread.
        val drawn = start + frame.getMetric(FrameMetrics.UNKNOWN_DELAY_DURATION) +
          frame.getMetric(FrameMetrics.INPUT_HANDLING_DURATION) +
          frame.getMetric(FrameMetrics.ANIMATION_DURATION) +
          frame.getMetric(FrameMetrics.LAYOUT_MEASURE_DURATION) + frame.getMetric(FrameMetrics.DRAW_DURATION)
        var moved = false
        while ((moves.peek() ?: Long.MAX_VALUE) <= drawn) {
          moves.remove()
          moved = true
        }
        if (moved) scroll.frame(start / 1e6, end / 1e6)
      }
      // Observe only this list. Stop receiving window frames during a stationary hold.
      // A new movement re-arms the listener, without a polling loop or a frame request.
      var listening = false
      fun disarm() {
        if (!listening) return
        listening = false
        runCatching { window.removeOnFrameMetricsAvailableListener(listener) }
      }
      val pause = Runnable { disarm() }
      view.setOnScrollChangeListener { _, _, _, _, _ ->
        if (!listening) {
          listening = runCatching { window.addOnFrameMetricsAvailableListener(listener, handler) }.isSuccess
        }
        if (listening) {
          moves.add(System.nanoTime())
          main.removeCallbacks(pause)
          main.postDelayed(pause, 100)
        }
      }
      // RN starts its momentum-end detection on UP only. A parent can instead cancel
      // the drag. Do not consume the event or change how the list handles it.
      view.setOnTouchListener { _, event ->
        when (event.actionMasked) {
          MotionEvent.ACTION_CANCEL, MotionEvent.ACTION_DOWN -> finish()
          MotionEvent.ACTION_UP -> view.setOnTouchListener(null)
        }
        false
      }
      active = id
      detach = {
        view.setOnTouchListener(null)
        view.setOnScrollChangeListener(null)
        main.removeCallbacks(pause)
        disarm()
        handler.post {
          if (!incomplete && moves.isEmpty()) scroll.rate()?.let {
            windowReadings.add(mapOf("id" to id, "lostMsPerSecond" to it))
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
