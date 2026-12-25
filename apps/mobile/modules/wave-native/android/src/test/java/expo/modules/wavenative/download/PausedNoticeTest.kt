package expo.modules.wavenative.download

import android.app.NotificationManager
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** The "Paused" notification the stopped download service leaves, through Cancel All and its Undo. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class PausedNoticeTest {
  private val context = RuntimeEnvironment.getApplication()
  private val notices = shadowOf(context.getSystemService(NotificationManager::class.java))
  private fun shown() = notices.allNotifications.map { notice ->
    listOf(shadowOf(notice).contentTitle, shadowOf(notice).contentText) + notice.actions.map { it.title }
  }

  @Test fun `Undo of Cancel All brings it back with its Resume`() {
    val downloads = AndroidDownloads.get(context)
    downloads.pauseAll()
    for (id in listOf("a", "b"))
      downloads.jobs.enqueue(mapOf("videoId" to id, "title" to id, "artists" to emptyList<String>(), "durationMs" to 1L), null, "youtube")
    val removal = downloads.cancelAll(null)!!
    assertEquals(emptyList<Any>(), shown())
    assertEquals(2, downloads.restore(removal.token, emptyList()))
    assertEquals(listOf(listOf("Paused", "2 left", "Resume", "Cancel All")), shown())
    downloads.cancelRequests(listOf("a", "b"))
    assertEquals(emptyList<Any>(), shown())
  }
}
