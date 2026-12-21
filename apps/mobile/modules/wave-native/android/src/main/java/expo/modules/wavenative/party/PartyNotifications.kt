package expo.modules.wavenative.party

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri

class PartyDecisionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val id = intent.data?.lastPathSegment ?: return
    PartyHost.current?.decide(id, intent.action == "approve")
  }
}

internal class PartyNotifications(private val context: Context) {
  private val manager = context.getSystemService(NotificationManager::class.java)
  private val shown = mutableSetOf<String>()

  fun show(id: String, channel: String, line: String, approve: String, decline: String) {
    if (!manager.areNotificationsEnabled()) return
    val key = "party_requests"
    manager.createNotificationChannel(NotificationChannel(key, channel, NotificationManager.IMPORTANCE_DEFAULT).apply {
      setSound(null, null)
      enableVibration(true)
      vibrationPattern = longArrayOf(0L, 220L)
    })
    fun choice(action: String, label: String): Notification.Action {
      val intent = Intent(context, PartyDecisionReceiver::class.java)
        .setAction(action).setData(Uri.parse("wave-party://request/$id"))
      val pending = PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_IMMUTABLE)
      return Notification.Action.Builder(null, label, pending).build()
    }
    val note = Notification.Builder(context, key)
      .setSmallIcon(android.R.drawable.ic_media_play)
      .setContentTitle(line).setStyle(Notification.BigTextStyle().bigText(line))
      .setOnlyAlertOnce(true).setTimeoutAfter(20 * 60_000L)
      .addAction(choice("decline", decline)).addAction(choice("approve", approve))
      .build()
    runCatching { manager.notify(id, 1, note); shown.add(id) }
  }

  fun cancel(id: String) {
    if (shown.remove(id)) manager.cancel(id, 1)
  }

  fun clear() = shown.toList().forEach(::cancel)
}
