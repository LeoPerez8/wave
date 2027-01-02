package expo.modules.wavenative.log

import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import androidx.core.content.FileProvider
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.UIManager
import com.facebook.react.bridge.UIManagerListener
import com.facebook.react.common.annotations.UnstableReactNativeAPI
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.common.UIManagerType
import expo.modules.wavenative.account.AndroidWaveAccount
import expo.modules.wavenative.account.WaveAccountException
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

/**
 * The app log's file for JS ([AppLogFile]): appending batches, reading and
 * trimming it, the phone's details for the exported file's header, and saving
 * or sharing it from Settings › Developer. Core decides what goes in it.
 */
@OptIn(UnstableReactNativeAPI::class)
class AppLogModule : Module() {
  private val context: Context get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val log: AppLogFile get() = AppLogFile.of(context)
  private val timingFrames = AndroidTransitionFrames { context }
  private val scrollRuns = AndroidScrollRuns({ appContext.currentActivity }, timingFrames::intervalMs)
  private val firstFrames = AndroidFirstFrames({ appContext.currentActivity }) { id, atMs ->
    sendEvent("timingFirstFrame", mapOf("id" to id, "atMs" to atMs))
  }
  private var unwatchJs: (() -> Unit)? = null
  /** Fabric's commits, for a navigation's first frame (#1569); added once Fabric is up. */
  private val commits = object : UIManagerListener {
    override fun didScheduleMountItems(uiManager: UIManager) = firstFrames.scheduled()
    override fun willDispatchViewUpdates(uiManager: UIManager) = Unit
    override fun willMountItems(uiManager: UIManager) = Unit
    override fun didMountItems(uiManager: UIManager) = Unit
    override fun didDispatchMountItems(uiManager: UIManager) = Unit
  }
  private var fabric: UIManager? = null

  /** Listens to Fabric's commits from the first timed navigation on. */
  private fun listenToCommits() {
    if (fabric != null) return
    val react = appContext.reactContext as? ReactContext ?: return
    if (!react.hasActiveReactInstance()) return
    fabric = runCatching { UIManagerHelper.getUIManager(react, UIManagerType.FABRIC) }.getOrNull()
      ?.also { it.addUIManagerEventListener(commits) }
  }
  private var stopListening: List<() -> Unit> = emptyList()

  override fun definition() = ModuleDefinition {
    Name("WaveAppLog")

    // Asking this runtime for the Hermes heap (JsHeap), and to write what it holds at a memory warning.
    Events("hermesHeapWanted", "memoryWarning", "timingFrames", "timingFirstFrame")

    // The JS thread is watched for freezes while this runtime lives (NativeLog).
    OnCreate {
      val react = appContext.reactContext ?: return@OnCreate
      // Already started at Application.onCreate; this covers a host that didn't dispatch it.
      NativeLog.start(react)
      (react as? ReactContext)?.let { unwatchJs = NativeLog.watchJs(it) }
      stopListening = listOf(
        JsHeap.app.listen { sendEvent("hermesHeapWanted") },
        NativeLog.onMemoryWarning { sendEvent("memoryWarning") },
      )
    }

    OnActivityEntersForeground {
      timingFrames.foreground()
      scrollRuns.foreground()
    }
    OnActivityEntersBackground {
      timingFrames.background()
      scrollRuns.background()
      firstFrames.background()
    }

    OnDestroy {
      Handler(Looper.getMainLooper()).post { timingFrames.background() }
      fabric?.removeUIManagerEventListener(commits)
      fabric = null
      firstFrames.dispose()
      scrollRuns.dispose()
      unwatchJs?.invoke()
      unwatchJs = null
      stopListening.forEach { it() }
      stopListening = emptyList()
    }

    // Resolve from Expo's async queue so JS yields without Android's screen-off timer tick.
    AsyncFunction("backgroundTurn") { -> Unit }

    Function("timingFrameIntervalMs") { timingFrames.intervalMs() }
    Function("startTimingFrames") { id: Int, ageMs: Double ->
      listenToCommits()
      firstFrames.prepare()
      timingFrames.start(id, ageMs)
    }
    /**
     * [id] committed at [atMs] (performance.now()'s clock): `timingFirstFrame` says when it drew.
     * With [sinceMs] (the step's start), nothing stamped the commit: it was before [atMs].
     */
    Function("awaitTimingFirstFrame") { id: Int, atMs: Double, sinceMs: Double? ->
      firstFrames.await(id, atMs, sinceMs)
    }
    /** The UI thread made [id]'s switch at [atMs] (a worklet's frame time), with no commit (#1600). */
    Function("awaitTimingUiFrame") { id: Int, atMs: Double -> firstFrames.awaitBegun(id, atMs) }
    Function("markTimingFrames") { id: Int, atMs: Double -> timingFrames.mark(id, atMs) }
    Function("stopTimingFrames") { id: Int ->
      timingFrames.stop(id) { result ->
        val motion = result?.motion
        sendEvent("timingFrames", mapOf("id" to id, "measured" to (result != null),
          "count" to (result?.count ?: 0), "longestGapMs" to (result?.longestGapMs ?: 0.0),
          "motion" to motion?.let { mapOf("count" to it.count, "longestGapMs" to it.longestGapMs) }))
      }
    }
    /** How much of [fromMs]..[toMs] (performance.now()'s clock) Wave's process was suspended or off screen. */
    Function("pausedMs") { fromMs: Double, toMs: Double -> NativeLog.pausedMs(fromMs.toLong(), toMs.toLong()).toDouble() }
    /** Times the frames of every list that moves from now on, for `takeScrollRuns` (#2874). */
    Function("watchScrollRuns") { scrollRuns.start() }
    /** The runs since the last call ([ScrollRuns.take]'s numbers). */
    Function("takeScrollRuns") { scrollRuns.take() }
    Function("takeTimingHitches") { NativeLog.takeTimingHitches() }

    /** JS's answer to hermesHeapWanted: the Hermes heap in bytes. */
    Function("reportHermesHeap") { bytes: Double -> JsHeap.app.reported(bytes.toLong()) }

    /** The route showing, which a freeze's entry names. */
    Function("setScreen") { path: String -> NativeLog.screen = path }

    /** Settings › Developer's debug trigger: an uncaught Kotlin exception on the main thread. */
    Function("crash") {
      Handler(Looper.getMainLooper()).post { throw DeveloperCrash("A crash from Settings › Developer") }
    }

    /** Appends formatted entries off the JS thread; resolves the log's size in bytes. */
    AsyncFunction("append") { text: String -> log.append(text).toDouble() }

    /** Appends at once, on the JS thread: for a fatal error, before the process goes. */
    Function("appendNow") { text: String -> log.append(text).toDouble() }

    AsyncFunction("read") { -> log.read() }

    /** Drops the oldest [bytes] bytes (Core's `trimLog`). */
    AsyncFunction("dropHead") { bytes: Double -> log.dropHead(bytes.toLong()) }

    /**
     * Compresses [body] (Core's `nextLogUpload`: the header, then the entries) and sends it to
     * the sync service with the Wave account's session (`POST /v1/logs`), off the JS thread.
     * Resolves the service's status; offline, signed out or a session it ended rejects with the
     * account's `ERR_WAVE_*` code.
     */
    AsyncFunction("upload") { body: String ->
      try {
        AndroidWaveAccount.get(context).client.sendLog(AppLogUpload.gzip(body)).status
      } catch (e: WaveAccountException) {
        throw CodedException(e.failure.code, e.failure.notice, null)
      }
    }

    /** Wave's version and build, Android's version, the phone and its font scale. */
    Function("device") {
      val packages = context.packageManager
      val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        packages.getPackageInfo(context.packageName, PackageManager.PackageInfoFlags.of(0))
      } else {
        @Suppress("DEPRECATION")
        packages.getPackageInfo(context.packageName, 0)
      }
      mapOf(
        "appVersion" to (info.versionName ?: "unknown"),
        "appBuild" to info.longVersionCode.toString(),
        "androidVersion" to Build.VERSION.RELEASE,
        "androidApi" to Build.VERSION.SDK_INT,
        "manufacturer" to Build.MANUFACTURER,
        "model" to Build.MODEL,
        "fontScale" to context.resources.configuration.fontScale.toDouble(),
      )
    }

    /**
     * Writes [header] and the log to `cache/logs/<fileName>` and opens the share
     * sheet with it as a `.txt` file. Earlier exports are deleted first.
     */
    AsyncFunction("share") { header: String, fileName: String ->
      val exports = File(context.cacheDir, AppLogFile.DIRECTORY)
      exports.listFiles()?.forEach { it.delete() }
      val export = File(exports, File(fileName).name)
      // Native entries still on their way to the file go in the export too.
      WaveLog.flush()
      log.exportTo(export, header)
      val uri = FileProvider.getUriForFile(context, "${context.packageName}.logs", export)
      val send = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_STREAM, uri)
        putExtra(Intent.EXTRA_SUBJECT, export.name)
        clipData = ClipData.newRawUri(export.name, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      val chooser = Intent.createChooser(send, "Export Logs")
      val activity = appContext.currentActivity
      if (activity != null) {
        activity.runOnUiThread { activity.startActivity(chooser) }
      } else {
        context.startActivity(chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
    }

    /** Saves a new copy to Download/Wave without asking for storage access (Android 12+). */
    AsyncFunction("saveToDownloads") { header: String, fileName: String ->
      WaveLog.flush()
      val resolver = context.contentResolver
      val values = ContentValues().apply {
        put(MediaStore.Downloads.DISPLAY_NAME, File(fileName).name)
        put(MediaStore.Downloads.MIME_TYPE, "text/plain")
        put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/Wave")
        put(MediaStore.Downloads.IS_PENDING, 1)
      }
      val collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
      // Each insert creates a new file; MediaStore adds a suffix when the name already exists.
      val uri = resolver.insert(collection, values)
        ?: throw IllegalStateException("Downloads couldn't create the log file")
      try {
        val output = resolver.openOutputStream(uri, "w")
          ?: throw IllegalStateException("Couldn't open the Downloads log file")
        output.use { log.exportTo(it, header) }
        val published = resolver.update(uri, ContentValues().apply {
          put(MediaStore.Downloads.IS_PENDING, 0)
        }, null, null)
        check(published == 1) { "Downloads couldn't publish the log file" }
      } catch (error: Exception) {
        runCatching { resolver.delete(uri, null, null) }.onFailure { error.addSuppressed(it) }
        throw error
      }
    }
  }
}

/** The crash Settings › Developer forces in a debug build, to see it in the next export. */
class DeveloperCrash(message: String) : RuntimeException(message)
