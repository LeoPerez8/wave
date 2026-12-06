package expo.modules.wavenative.recognize

import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import expo.modules.wavenative.player.JsRuntime
import expo.modules.wavenative.player.PlaybackService

/**
 * Stars or unstars a recognized song from the match notification's star button, or plays it
 * from its Play button, without opening Wave. The star button's PendingIntent starts it (a
 * notification action may start a service from the background). The Play button's starts
 * PlaybackService in the foreground instead, at once, while the tap still allows it; that service
 * then hands the tap here ([forward]). It holds the JS runtime (headless on a cold start) until JS
 * has answered every tap (`RecognizeModule`'s `tileFavoriteDone`), or a minute has gone by.
 */
class RecognizeFavoriteService : Service() {
  private val giveUp = Runnable { stopSelf() }
  private var lastStartId = 0

  override fun onCreate() {
    super.onCreate()
    running = this
  }

  override fun onBind(intent: Intent): IBinder? = null

  /** A tap never outlives Wave's process, so Android shouldn't restart the service. */
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    lastStartId = startId
    val match = intent?.getStringExtra(EXTRA_MATCH)
    if (match == null) {
      if (RecognizeFavoriteInbox.shared.idle()) stopSelf(startId)
      return START_NOT_STICKY
    }
    JsRuntime.ensureStarted(this, RUNTIME_OWNER)
    RecognizeFavoriteInbox.shared.add(
      match,
      intent.getBooleanExtra(EXTRA_ON, true),
      intent.getBooleanExtra(EXTRA_PLAY, false),
    )
    main.removeCallbacks(giveUp)
    main.postDelayed(giveUp, TIMEOUT_MS)
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    if (running === this) running = null
    main.removeCallbacks(giveUp)
    RecognizeFavoriteInbox.shared.clear()
    JsRuntime.release(RUNTIME_OWNER)
    onSettled?.invoke()
    super.onDestroy()
  }

  companion object {
    /** The Play button's tap, as PlaybackService receives it. */
    const val PLAY_ACTION = "expo.modules.wavenative.recognize.PLAY"
    private const val EXTRA_MATCH = "expo.modules.wavenative.recognize.FAVORITE_MATCH"
    private const val EXTRA_ON = "expo.modules.wavenative.recognize.FAVORITE_ON"
    private const val EXTRA_PLAY = "expo.modules.wavenative.recognize.FAVORITE_PLAY"
    private const val RUNTIME_OWNER = "recognizeFavorite"
    private const val TIMEOUT_MS = 60_000L
    private val main = Handler(Looper.getMainLooper())
    /** Read and written on the main thread only, as the service's callbacks run there. */
    private var running: RecognizeFavoriteService? = null

    /** Every tap is answered or given up on (the service went): PlaybackService's hook. */
    var onSettled: (() -> Unit)? = null

    /** The star button's tap: [on] stars the kept match's song, else unstars it. */
    fun tap(context: Context, kept: String, on: Boolean, generation: Int): PendingIntent =
      PendingIntent.getService(
        context,
        0,
        Intent(context, RecognizeFavoriteService::class.java)
          .setData(Uri.parse("wave-recognize://favorite/$generation"))
          .putExtra(EXTRA_MATCH, kept)
          .putExtra(EXTRA_ON, on),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )

    /**
     * The Play button's tap: plays the kept match's song through Wave's playback service. It
     * starts PlaybackService as a foreground service, which goes foreground at once
     * (`RecognizePlayForeground`), so the media playback that follows once JS has found the song
     * doesn't depend on the tap's background-start exemption lasting that long.
     */
    fun play(context: Context, kept: String, generation: Int): PendingIntent =
      PendingIntent.getForegroundService(
        context,
        0,
        Intent(context, PlaybackService::class.java)
          .setAction(PLAY_ACTION)
          .setData(Uri.parse("wave-recognize://play/$generation"))
          .putExtra(EXTRA_MATCH, kept)
          .putExtra(EXTRA_PLAY, true),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )

    /** Hands a Play tap PlaybackService received, now in the foreground, to this service. */
    fun forward(context: Context, tap: Intent) {
      context.startService(
        Intent(context, RecognizeFavoriteService::class.java).setData(tap.data).putExtras(tap),
      )
    }

    /**
     * JS answered tap [tap]; the service goes once none is left. Stopping by the last start id
     * keeps it for a tap Android is already delivering.
     */
    fun done(tap: Int) {
      main.post {
        if (!RecognizeFavoriteInbox.shared.done(tap)) return@post
        running?.let { it.stopSelf(it.lastStartId) }
      }
    }
  }
}
