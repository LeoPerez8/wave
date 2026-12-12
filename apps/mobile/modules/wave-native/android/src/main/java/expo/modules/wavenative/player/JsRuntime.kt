package expo.modules.wavenative.player

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactInstanceEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import expo.modules.wavenative.log.WaveLog

/**
 * Keeps Wave's React Native runtime running for Android Auto, a resumed queue,
 * playback ([PlaybackRuntimeHold]), downloads, a Library lookup and a Recognize tile
 * session, with or without the Activity. Each holds it as its own owner ([RuntimeOwners]).
 *
 * [ensureStarted] starts the app's (single, lazy) `ReactHost` if it isn't
 * running, so a cold start from Auto or a media button loads the JS bundle headless. The Activity
 * opening later attaches to the same host, so there is one JS runtime and one
 * set of app services. It then holds the `WaveService` headless task, whose JS
 * side starts the app services (`apps/mobile/index.ts`). While a headless task
 * runs, React Native keeps JS timers going without a resumed Activity; Wave's
 * queue and play history rely on them. A reload (an OTA update applied) brings a
 * new `ReactContext`, and the task starts again there while an owner wants it
 * ([HeadlessTaskPlacement], #2080). [release] ends the task; the runtime itself is
 * never torn down here.
 *
 * Main thread only.
 */
object JsRuntime {
  const val TASK_KEY = "WaveService"
  const val LOG_TAG = "WaveAuto"

  private val main = Handler(Looper.getMainLooper())
  private val owners = RuntimeOwners()
  private var host: ReactHost? = null

  private val task = HeadlessTaskPlacement<ReactContext>(
    owners,
    start = { context ->
      Log.i(LOG_TAG, "Starting the $TASK_KEY headless task")
      HeadlessJsTaskContext.getInstance(context).startTask(
        HeadlessJsTaskConfig(
          TASK_KEY,
          Arguments.createMap(),
          /* timeout = */ 0,
          /* isAllowedInForeground = */ true,
        ),
      )
    },
    isRunning = { context, id -> HeadlessJsTaskContext.getInstance(context).isTaskRunning(id) },
    finish = { context, id -> HeadlessJsTaskContext.getInstance(context).finishTask(id) },
  )

  /** Every context the host brings, the first and each reload's, gets the task while wanted. */
  private val listener = object : ReactInstanceEventListener {
    override fun onReactContextInitialized(context: ReactContext) {
      Log.i(LOG_TAG, "JS runtime ready at ${SystemClock.elapsedRealtime()} ms")
      startTask(context)
    }
  }

  /** Starts the runtime (if needed) and holds the headless task. */
  fun ensureStarted(context: Context, owner: String = "auto") {
    check(Looper.myLooper() == Looper.getMainLooper()) { "JsRuntime is main-thread only" }
    owners.acquire(owner)
    val host = (context.applicationContext as? ReactApplication)?.reactHost ?: run {
      WaveLog.w(LOG_TAG, "No ReactHost: can't start JS for Auto")
      return
    }
    if (this.host !== host) {
      this.host = host
      // Listened for whoever started the host (usually the Activity), so a reload's context
      // gets the task too.
      host.addReactInstanceEventListener(listener)
    }
    val current = host.currentReactContext
    if (current != null && current.hasActiveReactInstance()) {
      startTask(current)
      return
    }
    Log.i(LOG_TAG, "Starting JS runtime headless at ${SystemClock.elapsedRealtime()} ms")
    // Idempotent: a host that is already starting returns the same task.
    host.start()
  }

  /** Ends the headless task, e.g. when Auto disconnects or the service is destroyed. */
  fun release(owner: String = "auto") {
    check(Looper.myLooper() == Looper.getMainLooper()) { "JsRuntime is main-thread only" }
    owners.release(owner)
    task.end()
  }

  /**
   * [DEBUG-5d1a] Temporary: whether the headless task runs and who holds the runtime,
   * for ScreenOffProbe's lines. Remove with it.
   */
  fun debugState(): String {
    val owned = "runtime owners: ${owners.names().ifEmpty { listOf("none") }.joinToString("+")}"
    val state = task.describe(host?.currentReactContext) { context, id ->
      val tasks = HeadlessJsTaskContext.getInstance(context)
      val running = if (tasks.isTaskRunning(id)) "running" else "not running"
      "$running (any active: ${tasks.hasActiveTasks()})"
    }
    return "$state, $owned"
  }

  /** Starts the task in [context] unless it already runs there. */
  private fun startTask(context: ReactContext) {
    // Posted so a start from React Native's own callback doesn't re-enter it.
    main.post { task.place(context) }
  }
}
