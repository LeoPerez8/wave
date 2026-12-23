package expo.modules.wavenative.player

import android.os.Handler
import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import java.io.File
import java.time.Duration
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** The real ExoPlayer on real files: silent WAVs that play, and MP3s that aren't one. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class UnplayableFilesTest {
  @get:Rule val folder = TemporaryFolder()

  private lateinit var player: ExoPlayer
  private lateinit var files: UnplayableFiles
  private val passed = mutableListOf<String>()
  private val marks = PassedOver()
  private var stops = 0
  private var fading = false

  /** Every song the player moved to, in order. */
  private val moves = mutableListOf<String?>()

  @Before fun build() {
    player = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
    files = UnplayableFiles(object : UnplayableFilesHost {
      override val player: Player get() = this@UnplayableFilesTest.player
      override fun streams(item: MediaItem?) = item?.mediaId?.startsWith("stream") == true
      override val fadingOut get() = fading
      override fun later(block: () -> Unit) {
        Handler(Looper.getMainLooper()).post(block)
      }
      override fun passingTo(key: String, failed: String?, arrived: Arrival) {
        passed += key
        marks.mark(key, failed, arrived, 0)
      }
      override fun stopping() {
        stops++
      }
    })
    player.addListener(files)
    player.addListener(object : Player.Listener {
      override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
        moves += mediaItem?.mediaId
      }
    })
  }

  @After fun release() = player.release()

  private fun song(key: String) = songFile(folder.root, key)

  private fun load(vararg keys: String, playing: Boolean = true, repeat: Int = Player.REPEAT_MODE_OFF) {
    player.setMediaItems(keys.map(::song))
    player.repeatMode = repeat
    player.playWhenReady = playing
    player.prepare()
  }

  /** Lets the player work until [done], for a few seconds at most. */
  private fun until(what: String, done: () -> Boolean) {
    val deadline = System.nanoTime() + 10_000_000_000
    while (!done()) {
      assertTrue("$what; on ${player.currentMediaItem?.mediaId}, state ${player.playbackState}, moves $moves, ${player.playerError?.cause}", System.nanoTime() < deadline)
      shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(10))
      Thread.sleep(2)
    }
  }

  private val current get() = player.currentMediaItem?.mediaId

  private fun untilReady(key: String) = until("$key plays") { current == key && player.playbackState == Player.STATE_READY }

  private fun untilStopped() = until("stops") { stops > 0 && !player.playWhenReady }

  @Test fun aBrokenFileIsPassedOverAndTheNextSongPlays() {
    load("bad1", "bad2", "good")
    untilReady("good")
    assertTrue(player.playWhenReady)
    assertEquals(listOf("bad2", "good"), passed)
    assertEquals(0, stops)
  }

  @Test fun withEveryFileBrokenEachIsTriedOnceWhateverTheRepeat() {
    for (repeat in listOf(Player.REPEAT_MODE_OFF, Player.REPEAT_MODE_ALL, Player.REPEAT_MODE_ONE)) {
      stops = 0
      passed.clear()
      load("bad1", "bad2", "bad3", repeat = repeat)
      untilStopped()
      assertEquals(listOf("bad2", "bad3"), passed)
      assertEquals(1, stops)
    }
  }

  @Test fun repeatAllGoesBackToTheSongsBeforeOnce() {
    load("bad1", "bad2", "bad3", playing = false, repeat = Player.REPEAT_MODE_ALL)
    player.seekTo(1, 0)
    player.play()
    untilStopped()
    assertEquals(listOf("bad3", "bad1"), passed)
  }

  @Test fun repeatOneGoesOnToTheNextSong() {
    load("bad1", "good", repeat = Player.REPEAT_MODE_ONE)
    untilReady("good")
  }

  @Test fun aNewLapsKeysAreTheSameFiles() {
    load("bad1#1", "bad1#2", "bad2#3", repeat = Player.REPEAT_MODE_ALL)
    untilStopped()
    assertEquals(listOf("bad2#3"), passed)
  }

  @Test fun aPausedPlayerStaysPausedOnItsSongAndNextLoadsTheOneAfter() {
    load("bad1", "good", playing = false)
    until("fails") { player.playerError != null }
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals("bad1", current)
    player.seekToNextMediaItem()
    untilReady("good")
    assertFalse(player.playWhenReady)
  }

  @Test fun afterItStoppedNextPreviousAndAnotherSongPlay() {
    val away = mapOf<String, () -> Unit>(
      "good1" to { player.seekToPrevious() },
      "good2" to { player.seekToDefaultPosition(0) },
    )
    for ((key, move) in away) {
      stops = 0
      load(key, "bad1", playing = false)
      player.seekTo(1, 0)
      player.play()
      untilStopped()
      move()
      untilReady(key)
      assertTrue(player.playWhenReady)
    }
    stops = 0
    load("bad1", repeat = Player.REPEAT_MODE_OFF)
    untilStopped()
    player.addMediaItem(song("good3"))
    player.seekToNext()
    untilReady("good3")
    assertTrue(player.playWhenReady)
  }

  @Test fun previousOnAStoppedSongWithNoneBeforeTriesItAgain() {
    load("bad1")
    untilStopped()
    File(folder.root, "bad1").writeBytes(SILENT_WAV)
    player.seekToPrevious()
    untilReady("bad1")
    assertTrue(player.playWhenReady)
  }

  @Test fun aPauseByTheOwnerAfterItStoppedIsTheirs() {
    load("good", "bad1", playing = false)
    player.seekTo(1, 0)
    player.play()
    untilStopped()
    files.ownerPlayedOrPaused()
    player.seekToPrevious()
    untilReady("good")
    assertFalse(player.playWhenReady)
  }

  @Test fun aStreamsFailureIsLeftAlone() {
    load("stream", "good")
    until("fails") { player.playerError != null }
    shadowOf(Looper.getMainLooper()).idle()
    player.seekToNextMediaItem()
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(emptyList<String>(), passed)
    assertEquals(Player.STATE_IDLE, player.playbackState)
  }

  @Test fun theSongFadingOutSoundsToItsEndBeforePlaybackStops() {
    fading = true
    load("bad1")
    until("fails") { player.playerError != null }
    shadowOf(Looper.getMainLooper()).idle()
    assertTrue(player.playWhenReady)
    fading = false
    files.fadeEnded()
    untilStopped()
  }

  @Test fun songsThatBreakPartWayDontLoopAndOnePlayedThroughClearsThem() {
    val tried = TriedSongs()
    val songs = listOf("a", "b", "c")
    tried.failed("a")
    assertEquals(1, tried.next(songs, 0, wraps = true))
    // "b" opened and sounded before it broke: that alone doesn't bring "a" back.
    tried.failed("b")
    tried.failed("c")
    assertNull(tried.next(songs, 2, wraps = true))
    tried.clear()
    assertEquals(0, tried.next(songs, 2, wraps = true))
    assertNull(tried.next(songs, 2, wraps = false))
  }

  @Test fun eachPassedOverMoveIsReportedOnceAndForgottenLater() {
    val moves = PassedOver()
    moves.mark("b", "a", Arrival(null, "playlist"), 0)
    moves.mark("c", "x", Arrival(null, "playlist"), 10)
    assertEquals("error", moves.take("b", "a", 20))
    assertNull(moves.take("b", "a", 20))
    assertNull(moves.take(null, "a", 20))
    assertNull(moves.take("c", "x", 5_000))
  }

  @Test fun aSongThatEndedBeforeBrokenFilesIsLeftAsItEnded() {
    load("good", "bad1", "bad2", "good2")
    untilReady("good")
    player.seekTo(59_900)
    untilReady("good2")
    assertEquals(listOf("bad2", "good2"), passed)
    // The controller heard of nothing between the first song and the last.
    assertEquals("auto", marks.take("good2", "good", 0))
  }

  @Test fun aSongSkippedOntoABrokenFileIsLeftAsSkipped() {
    load("good", "bad1", "good2", playing = false)
    untilReady("good")
    player.seekToNextMediaItem()
    player.play()
    untilReady("good2")
    assertEquals("seek", marks.take("good2", "good", 0))
  }

  @Test fun aSongWhoseOwnFileBreaksIsLeftForTheErrorHoweverManyFollow() {
    load("bad1", "bad2", "good")
    untilReady("good")
    assertEquals("error", marks.take("good", "bad1", 0))
    assertEquals("error", marks.take("bad2", "bad1", 0))
  }

  @Test fun aSongFadingOutAsTheNextOneBreaksIsLeftByTheCrossfade() {
    load("good", playing = false)
    untilReady("good")
    val before = player
    player = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
    player.setMediaItems(listOf(song("bad1"), song("good2")))
    before.removeListener(files)
    player.addListener(files)
    files.handedOver()
    before.release()
    player.playWhenReady = true
    player.prepare()
    untilReady("good2")
    assertEquals("crossfade", marks.take("good2", "good", 0))
  }
}
