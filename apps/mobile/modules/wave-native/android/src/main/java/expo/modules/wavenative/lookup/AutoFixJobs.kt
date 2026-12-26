package expo.modules.wavenative.lookup

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.os.Handler
import android.os.Looper
import expo.modules.wavenative.log.WaveLog
import expo.modules.wavenative.player.JsRuntime

/**
 * Wave's own fixes with Wave closed (docs/spec/automatic-fixes.md, #2928): a JobScheduler job that
 * runs while the phone charges on an unmetered network and wakes JS, whose service
 * (`autoFix.ts`) does the batch and says when to run again ([done]). It holds the JS runtime
 * meanwhile, so JS timers go on as they do while a download runs. No notification.
 *
 * Not the followed-artists check's worker: expo-background-task runs every task it has in one
 * WorkManager worker, with one interval (the last one registered), any network and one time limit
 * for all, so a batch there would run on battery and mobile data and could take the check's time.
 *
 * JS asks whether a run waits ([waiting]) as it starts, since the job may have started it, and
 * hears [onChange] after that. Everything but [waiting] is the main thread's.
 */
object AutoFixJobs {
  /** The job's id in JobScheduler (514001 to 514003 are the pre-download's, Normalize Volume's and the Wi-Fi wait's). */
  private const val JOB_ID = 514_004
  private const val TAG = "LibraryHealth"
  private const val RUNTIME_OWNER = "autoFix"

  /** The first run after it is asked for: the open app has its own batches. */
  private const val FIRST_MS = 10 * 60_000L
  /** A run JS hasn't ended by now is ended here, before Android's 10 minutes. */
  private const val GIVE_UP_MS = 8 * 60_000L
  private const val AFTER_GIVING_UP_MS = 60 * 60_000L
  /** What a stopped batch has to save before its timers may pause. */
  private const val WIND_DOWN_MS = 5_000L

  /** A run of the job, which [finish] tells Android is over. */
  private class Run(val app: Context, val finish: () -> Unit)

  private val main = Handler(Looper.getMainLooper())
  @Volatile private var run: Run? = null
  /** What JS last asked of the job during this run ([schedule]); null: nothing. */
  private var wanted: Boolean? = null

  /** Hears a run start (false) or stop (true), while JS is there. */
  @Volatile var onChange: ((stopped: Boolean) -> Unit)? = null

  private val giveUp = Runnable {
    val late = run ?: return@Runnable
    WaveLog.w(TAG, "Automatic fixes with Wave closed didn't end in time")
    stopped()
    late.finish()
    if (wanted != false) schedule(late.app, AFTER_GIVING_UP_MS)
  }
  private val letRuntimeGo = Runnable { JsRuntime.release(RUNTIME_OWNER) }

  /** Whether a run waits for JS to end it. */
  fun waiting(): Boolean = run != null

  /**
   * Asks Android for the job, unless it has it already; [on] false takes it back. Asked for again
   * while a run ends (lookups turned off, then on), the end of that run schedules it.
   */
  fun schedule(context: Context, on: Boolean) {
    val app = context.applicationContext
    main.post {
      wanted = on
      val scheduler = app.getSystemService(JobScheduler::class.java) ?: return@post
      if (!on) scheduler.cancel(JOB_ID)
      else if (run == null && scheduler.getPendingJob(JOB_ID) == null) schedule(app, FIRST_MS)
    }
  }

  /**
   * JS ended the run: the next comes after [nextMs] at least, or when asked for again (null), which
   * may have been during this one.
   */
  fun done(nextMs: Long?) {
    main.post {
      val ended = run ?: return@post
      close()
      letRuntimeGo.run()
      ended.finish()
      if (wanted != false) (nextMs ?: FIRST_MS.takeIf { wanted == true })?.let { schedule(ended.app, it) }
    }
  }

  internal fun started(context: Context, finish: () -> Unit) {
    run = Run(context.applicationContext, finish)
    wanted = null
    main.removeCallbacks(letRuntimeGo)
    main.postDelayed(giveUp, GIVE_UP_MS)
    JsRuntime.ensureStarted(context, RUNTIME_OWNER)
    onChange?.invoke(false)
  }

  /**
   * Android stops the run: unplugged, off Wi-Fi, out of time, or [takenBack]. It runs any but the
   * last again by itself.
   */
  internal fun stopped(takenBack: Boolean = false) {
    val ended = run ?: return
    close()
    if (takenBack && wanted == true) schedule(ended.app, FIRST_MS)
    onChange?.invoke(true)
    main.postDelayed(letRuntimeGo, WIND_DOWN_MS)
  }

  private fun close() {
    run = null
    main.removeCallbacks(giveUp)
  }

  private fun schedule(app: Context, afterMs: Long) {
    val job = JobInfo.Builder(JOB_ID, ComponentName(app, AutoFixJob::class.java))
      .setRequiresCharging(true)
      .setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED)
      // A song is written into a copy first.
      .setRequiresStorageNotLow(true)
      .setMinimumLatency(afterMs)
      .setPersisted(true)
      .build()
    try {
      app.getSystemService(JobScheduler::class.java)?.schedule(job)
    } catch (e: RuntimeException) {
      WaveLog.w(TAG, "Couldn't schedule the automatic fixes with Wave closed", e)
    }
  }
}

/** The job of [AutoFixJobs]: JS does the work and ends it. */
class AutoFixJob : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    AutoFixJobs.started(this) { jobFinished(params, false) }
    return true
  }

  /** Android runs it again once the phone charges on Wi-Fi, unless Wave took it back. */
  override fun onStopJob(params: JobParameters): Boolean {
    val takenBack = params.stopReason == JobParameters.STOP_REASON_CANCELLED_BY_APP
    AutoFixJobs.stopped(takenBack)
    return !takenBack
  }
}
