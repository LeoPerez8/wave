package expo.modules.wavenative.invites

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import expo.modules.wavenative.R

/**
 * The Playlist invites channel: one notification per new invite to a collaborative playlist, from
 * the background check; a tap opens the invite's preview (`wave://playlist-invite/<id>`).
 */
object InviteNotifications {
  private const val CHANNEL = "playlistInvites"

  /** The preview route of the invite [id], in Wave's own scheme. */
  fun link(id: String): String = "wave://playlist-invite/${Uri.encode(id)}"

  fun post(context: Context, id: String, title: String, body: String, channel: String): Boolean {
    if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false
    val manager = context.getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26) {
      manager.createNotificationChannel(NotificationChannel(CHANNEL, channel, NotificationManager.IMPORTANCE_DEFAULT))
      if (manager.getNotificationChannel(CHANNEL)?.importance == NotificationManager.IMPORTANCE_NONE) return false
    }
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(link(id))).setPackage(context.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    val tap = PendingIntent.getActivity(context, id.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val notification = NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(R.drawable.wave_notification)
      .setContentTitle(title).setContentText(body)
      .setContentIntent(tap).setAutoCancel(true).build()
    return try { manager.notify(id, 0, notification); true } catch (_: SecurityException) { false }
  }
}
