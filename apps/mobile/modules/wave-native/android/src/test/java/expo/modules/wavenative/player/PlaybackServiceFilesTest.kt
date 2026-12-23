package expo.modules.wavenative.player

import android.os.Looper
import androidx.media3.common.Player
import androidx.media3.session.MediaSession
import java.time.Duration
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** The playback service itself, moved through its media session's player as a headset or the notification does, with no JS. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class PlaybackServiceFilesTest {
  @get:Rule val folder = TemporaryFolder()

  private val service = Robolectric.buildService(PlaybackService::class.java)
  private lateinit var player: Player

  @Before fun start() {
    service.create()
    val session = PlaybackService::class.java.getDeclaredField("session").apply { isAccessible = true }
    player = (session.get(service.get()) as MediaSession).player
  }

  @After fun stop() {
    service.destroy()
  }

  private fun until(what: String, done: () -> Boolean) {
    val deadline = System.nanoTime() + 10_000_000_000
    while (!done()) {
      assertTrue("$what; on ${player.currentMediaItem?.mediaId}, state ${player.playbackState}, ${player.playerError?.cause}", System.nanoTime() < deadline)
      shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(10))
      Thread.sleep(2)
    }
  }

  private fun untilOn(key: String) =
    until("$key loads") { player.currentMediaItem?.mediaId == key && player.playbackState == Player.STATE_READY }

  private fun load(vararg keys: String, at: Int = 0, playing: Boolean = true, repeat: Int = Player.REPEAT_MODE_OFF) {
    player.setMediaItems(keys.map { songFile(folder.root, it) }, at, 0)
    player.repeatMode = repeat
    player.playWhenReady = playing
    player.prepare()
  }

  @Test fun theQueuePlaysPastABrokenFile() {
    load("bad", "good")
    untilOn("good")
    assertTrue(player.playWhenReady)
  }

  @Test fun withNothingLeftItPausesAndNextOrPreviousPlays() {
    load("good", "bad1", "bad2", at = 1)
    until("pauses") { !player.playWhenReady }
    assertEquals("bad2", player.currentMediaItem?.mediaId)
    player.seekToDefaultPosition(0)
    untilOn("good")
    assertTrue(player.playWhenReady)
  }

  @Test fun everyFileBrokenStopsWithRepeatAll() {
    load("bad1", "bad2", repeat = Player.REPEAT_MODE_ALL)
    until("pauses") { !player.playWhenReady }
    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
    assertEquals(Player.STATE_IDLE, player.playbackState)
  }

  @Test fun aPausedPlayerStaysPaused() {
    load("bad", "good", playing = false)
    until("fails") { player.playerError != null }
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals("bad", player.currentMediaItem?.mediaId)
    player.seekToNext()
    untilOn("good")
    assertFalse(player.playWhenReady)
  }
}
