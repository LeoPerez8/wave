package expo.modules.wavenative.recognize

import android.net.Uri
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.drawable.Icon
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import expo.modules.wavenative.R
import expo.modules.wavenative.locale.NativeText
import expo.modules.wavenative.net.closeUnread
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * Recognize's notifications. A capture's ongoing one is quiet; a tile session's result
 * has its own channel, which shows heads-up. There is one result of each kind: a new
 * match replaces the last, and a new failure (No match among them) replaces the last.
 */
object RecognizeNotifications {
  const val RESULTS_CHANNEL = "wave-recognize-results"
  private const val LISTENING_CHANNEL = "wave-recognize"
  private const val MATCH = 772
  private const val FAILURE = 773
  private const val COVER_PX = 256
  private const val COVER_TIMEOUT_MS = 5_000
  /** The kept match a match notification is about, so its star button's answer finds it. */
  private const val KEPT_EXTRA = "expo.modules.wavenative.recognize.KEPT"
  /** Marks the star button among the match notification's actions, so its answer swaps it alone. */
  private const val STAR_EXTRA = "expo.modules.wavenative.recognize.STAR"

  private val main = Handler(Looper.getMainLooper())
  private var latestMatch = 0
  private var matchBuilder: Notification.Builder? = null

  fun listeningChannel(context: Context): String {
    context.getSystemService(NotificationManager::class.java).createNotificationChannel(
      NotificationChannel(LISTENING_CHANNEL, NativeText.get("recognize"), NotificationManager.IMPORTANCE_LOW).apply {
        setShowBadge(false)
      },
    )
    return LISTENING_CHANNEL
  }

  /**
   * PlaybackService's foreground notification from a Play tap until the song plays and the media
   * notification replaces it. Shown at once, so leaving the foreground always takes it away.
   */
  fun startingPlayback(context: Context): Notification =
    Notification.Builder(context, listeningChannel(context))
      .setSmallIcon(R.drawable.wave_notification)
      .setContentTitle(NativeText.get("startingPlayback"))
      .setCategory(Notification.CATEGORY_SERVICE)
      .setOngoing(true)
      .setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
      .build()

  /** Whether a result would reach the user. A channel not made yet will be made open. */
  fun resultsShown(context: Context): Boolean {
    val manager = context.getSystemService(NotificationManager::class.java)
    return manager.areNotificationsEnabled() &&
      manager.getNotificationChannel(RESULTS_CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE
  }

  /** Posts a match at once and adds its cover after, without alerting again. */
  fun postMatch(context: Context, title: String, text: String, coverUrl: String?, kept: String?) {
    main.post { postMatchOnMain(context, title, text, coverUrl, kept) }
  }

  private fun postMatchOnMain(context: Context, title: String, text: String, coverUrl: String?, kept: String?) {
    val app = context.applicationContext
    val manager = app.getSystemService(NotificationManager::class.java)
    val match = synchronized(this) { ++latestMatch }
    val builder = result(app, title, text)
    if (kept != null) builder.setContentIntent(openMatch(app, kept, match)).keep(kept)
    matchBuilder = builder
    manager.notify(MATCH, builder.build())
    if (coverUrl == null) return
    thread(name = "WaveRecognizeCover", isDaemon = true) {
      val cover = runCatching { cover(coverUrl) }.getOrNull() ?: return@thread
      main.post {
        // A newer match or the user may have cleared it while the cover loaded.
        val current = synchronized(this) { match == latestMatch }
        if (current && manager.activeNotifications.any { it.id == MATCH }) {
          manager.notify(MATCH, builder.setLargeIcon(cover).build())
        }
      }
    }
  }

  /**
   * The match resolved to [kept], which a tap now opens; its Play button ([playLabel]) and star
   * button ([favoriteLabel]), each none when null, join in the same silent update. Updating the
   * same builder keeps a late cover from restoring the old tap.
   */
  fun resolved(context: Context, kept: String, favoriteLabel: String?, favoriteOn: Boolean, playLabel: String?) {
    main.post {
      val manager = context.getSystemService(NotificationManager::class.java)
      val builder = matchBuilder ?: return@post
      if (manager.activeNotifications.none { it.id == MATCH }) return@post
      builder.setContentIntent(openMatch(context, kept, latestMatch)).keep(kept)
      builder.setActions(
        *listOfNotNull(
          playLabel?.let { play(context, kept, it) },
          favoriteLabel?.let { favorite(context, kept, it, favoriteOn) },
        ).toTypedArray(),
      )
      manager.notify(MATCH, builder.build())
    }
  }

  /**
   * The star button's tap on [kept] is done: it now reads [label], or stays as it was when
   * null; the Play button stays. Only while the match notification still shows that match; after Wave's process
   * went, the notification itself gives back its builder.
   */
  fun favorited(context: Context, kept: String, label: String?, on: Boolean) {
    if (label == null) return
    main.post {
      val app = context.applicationContext
      val manager = app.getSystemService(NotificationManager::class.java)
      val shown = manager.activeNotifications.firstOrNull { it.id == MATCH } ?: return@post
      if (shown.notification.extras.getString(KEPT_EXTRA) != kept) return@post
      val builder = matchBuilder ?: Notification.Builder.recoverBuilder(app, shown.notification).also { matchBuilder = it }
      val others = shown.notification.actions.orEmpty().filterNot { it.extras.getBoolean(STAR_EXTRA) }
      builder.setActions(*others.toTypedArray(), favorite(app, kept, label, on))
      manager.notify(MATCH, builder.build())
    }
  }

  private fun Notification.Builder.keep(kept: String): Notification.Builder =
    addExtras(Bundle().apply { putString(KEPT_EXTRA, kept) })

  /** Stars or unstars without opening Wave (RecognizeFavoriteService). */
  private fun favorite(context: Context, kept: String, label: String, on: Boolean): Notification.Action =
    Notification.Action.Builder(
      Icon.createWithResource(context, R.drawable.wave_notification),
      label,
      RecognizeFavoriteService.tap(context, kept, on, latestMatch),
    )
      .setAuthenticationRequired(true)
      .addExtras(Bundle().apply { putBoolean(STAR_EXTRA, true) })
      .build()

  /** Plays without opening Wave (through PlaybackService), from the lock screen too. */
  private fun play(context: Context, kept: String, label: String): Notification.Action =
    Notification.Action.Builder(
      Icon.createWithResource(context, R.drawable.wave_notification),
      label,
      RecognizeFavoriteService.play(context, kept, latestMatch),
    ).build()

  private fun openMatch(context: Context, kept: String, generation: Int): PendingIntent {
    val intent = recognizeIntent(context).setAction(RecognizeInbox.MATCH_ACTION)
      .setData(Uri.parse("wave-recognize://match/$generation"))
      .putExtra(RecognizeInbox.MATCH_EXTRA, kept)
    return PendingIntent.getActivity(context, MATCH, intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  /**
   * Stays until dismissed. Its action reopens RecognizeTileActivity, because only an
   * activity on screen may start the microphone's service. Unlike a match it alerts
   * each time: it's the session's only answer, even over a failure still showing.
   */
  fun postFailure(context: Context, title: String, text: String, actionLabel: String, microphone: Boolean) {
    val app = context.applicationContext
    val action = PendingIntent.getActivity(
      app,
      if (microphone) 1 else 0,
      RecognizeTileActivity.retry(app, microphone),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    val notification = result(app, title, text)
      .setAutoCancel(false)
      .setOnlyAlertOnce(false)
      .addAction(
        Notification.Action.Builder(Icon.createWithResource(app, R.drawable.wave_notification), actionLabel, action)
          .setAuthenticationRequired(true)
          .build(),
      )
      .build()
    app.getSystemService(NotificationManager::class.java).notify(FAILURE, notification)
  }

  /** The failure's action was pressed: Android doesn't clear a notification for that. */
  fun clearFailure(context: Context) {
    context.getSystemService(NotificationManager::class.java).cancel(FAILURE)
  }

  private fun result(context: Context, title: String, text: String): Notification.Builder {
    context.getSystemService(NotificationManager::class.java).createNotificationChannel(
      NotificationChannel(RESULTS_CHANNEL, NativeText.get("recognizedSongs"), NotificationManager.IMPORTANCE_HIGH),
    )
    return Notification.Builder(context, RESULTS_CHANNEL)
      .setSmallIcon(R.drawable.wave_notification)
      .setContentTitle(title)
      .setContentText(text)
      .setCategory(Notification.CATEGORY_STATUS)
      .setOnlyAlertOnce(true)
      .setAutoCancel(true)
  }

  private fun cover(url: String): Bitmap? {
    val connection = URL(url).openConnection() as HttpURLConnection
    connection.connectTimeout = COVER_TIMEOUT_MS
    connection.readTimeout = COVER_TIMEOUT_MS
    try {
      if (connection.responseCode != HttpURLConnection.HTTP_OK) {
        connection.closeUnread()
        return null
      }
      val bitmap = connection.inputStream.use(BitmapFactory::decodeStream) ?: return null
      return Bitmap.createScaledBitmap(bitmap, COVER_PX, COVER_PX, true)
    } finally {
      connection.disconnect()
    }
  }
}
