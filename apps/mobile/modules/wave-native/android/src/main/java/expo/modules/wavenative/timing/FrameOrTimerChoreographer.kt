package expo.modules.wavenative.timing

import android.os.Handler
import android.os.Looper
import android.view.Choreographer
import com.facebook.react.internal.ChoreographerProvider
import com.facebook.react.modules.core.ReactChoreographer
import expo.modules.wavenative.log.WaveLog

/**
 * React Native's frame clock (its JS timers, events and animations), on [FrameOrTimer]: the
 * display's frames, or a timer when none comes, as with the screen off (#1596).
 */
object FrameOrTimerChoreographer : ChoreographerProvider {
  private const val LOG_TAG = "WaveTiming"

  /**
   * How long a callback waits for a frame before the timer runs it. Frames come every 8 to 16 ms
   * with the screen on, so it only fires when they stop. With the screen off, JS timers are this
   * precise, and React Native's timer callback, which it posts again whenever it runs, wakes the
   * main thread 4 times a second while the runtime is held.
   */
  private const val FALLBACK_MS = 250L

  /**
   * Gives React Native this clock: before React Native starts, since the first to set it up wins.
   * Every process start (the app, a download worker, Android Auto) calls it. React Native taking
   * it is logged when it does ([getChoreographer]); a log without that line ran on frames alone.
   */
  fun install() {
    if (runCatching { ReactChoreographer.getInstance() }.isSuccess) {
      WaveLog.w(LOG_TAG, "React Native set up its frame clock before Wave's: JS timers stop with the screen off")
      return
    }
    ReactChoreographer.initialize(this)
  }

  override fun getChoreographer(): ChoreographerProvider.Choreographer {
    val frames = Choreographer.getInstance()
    val main = Handler(Looper.getMainLooper())
    val clock = FrameOrTimer<Choreographer.FrameCallback>(
      newFrame = { onFrame ->
        val frame = Choreographer.FrameCallback { onFrame(it) }
        object : FrameOrTimer.Posting {
          override fun post() = frames.postFrameCallback(frame)
          override fun cancel() = frames.removeFrameCallback(frame)
        }
      },
      newTimer = { onTimer ->
        val timer = Runnable { onTimer() }
        object : FrameOrTimer.Delayed {
          override fun post(delayMs: Long) { main.postDelayed(timer, delayMs) }
        }
      },
      nowNanos = System::nanoTime,
      fallbackMs = FALLBACK_MS,
      run = { callback, frameTimeNanos -> callback.doFrame(frameTimeNanos) },
    )
    WaveLog.i(LOG_TAG, "JS timers run on display frames, or every $FALLBACK_MS ms without them")
    return object : ChoreographerProvider.Choreographer {
      override fun postFrameCallback(callback: Choreographer.FrameCallback) = clock.post(callback)
      override fun removeFrameCallback(callback: Choreographer.FrameCallback) = clock.remove(callback)
    }
  }
}
