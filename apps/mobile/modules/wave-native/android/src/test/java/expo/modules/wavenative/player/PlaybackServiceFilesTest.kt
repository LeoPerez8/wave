package expo.modules.wavenative.player

import android.media.AudioAttributes
import android.media.AudioManager
import android.os.Looper
import android.os.SystemClock
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaController
import androidx.media3.session.MediaSession
import expo.modules.wavenative.yt.YtStreamFailure
import java.io.File
import java.io.IOException
import java.time.Duration
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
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
  private lateinit var session: MediaSession
  private lateinit var player: Player

  @Before fun start() {
    service.create()
    val field = PlaybackService::class.java.getDeclaredField("session").apply { isAccessible = true }
    session = field.get(service.get()) as MediaSession
    player = session.player
  }

  @After fun stop() {
    Repeats.session.listener = null
    // Kept for the life of the process: back to the defaults for the next test.
    CrossfadeLink.setSmart(true, 0)
    CrossfadeLink.setOverlap(0)
    service.destroy()
  }

  private fun until(what: String, done: () -> Boolean) {
    val deadline = System.nanoTime() + 10_000_000_000
    while (!done()) {
      assertTrue("$what; on ${player.currentMediaItem?.mediaId}, state ${player.playbackState} at ${player.currentPosition} ms with ${player.totalBufferedDuration} ms loaded, ${player.playerError?.cause}", System.nanoTime() < deadline)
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

  /** Wave's own controller, connected to the session, with the reasons JS would hear for each item change. */
  private fun hearReasons(): Pair<MediaController, List<String?>> {
    val future = MediaController.Builder(service.get(), session.token).buildAsync()
    until("connects") { future.isDone }
    val controller = future.get()
    val reasons = mutableListOf<String?>()
    var heard = controller.currentMediaItem?.mediaId
    controller.addListener(object : Player.Listener {
      override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
        if (Repeats.toldByService(reason, mediaItem?.mediaId, heard, fade = null)) return
        val passedOver = PassedOver.moves.take(mediaItem?.mediaId, heard, SystemClock.elapsedRealtime())
        reasons += PlayerEvents.transitionReason(reason, passedOver = passedOver)
        heard = mediaItem?.mediaId
      }

      override fun onPositionDiscontinuity(oldPosition: Player.PositionInfo, newPosition: Player.PositionInfo, reason: Int) {
        PassedOver.moves.takeReturn(
          oldPosition.mediaItem?.mediaId, newPosition.mediaItem?.mediaId, heard, SystemClock.elapsedRealtime(),
        )?.let { reasons += it }
      }
    })
    Repeats.session.listener = object : Repeats.Listener {
      override fun repeated(key: String) {
        reasons += "repeat"
      }

      override fun lapPlays(key: String) = Unit
    }
    return controller to reasons
  }

  @Test fun aSongPlayedThroughThatABrokenOneSendsBackToItselfIsHeardToHaveEnded() {
    load("good", "bad", repeat = Player.REPEAT_MODE_ALL)
    untilOn("good")
    val (controller, reasons) = hearReasons()
    val moves = mutableListOf<String?>()
    player.addListener(object : Player.Listener {
      override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
        moves += mediaItem?.mediaId
      }
    })
    player.seekTo(59_900)
    until("goes round") { moves.size == 2 }
    untilOn("good")
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(listOf("bad", "good"), moves)
    assertEquals(listOf("auto"), reasons.filter { it != "error" })
    controller.release()
  }

  /** Songs a second long, playing. */
  private fun loadShort(vararg keys: String, repeat: Int) {
    for (key in keys) File(folder.root, key).writeBytes(silentWav(1))
    load(*keys, repeat = repeat)
    untilOn(keys.first())
  }

  /** The player behind the session. */
  private fun exoPlayer(): ExoPlayer {
    val field = PlaybackService::class.java.getDeclaredField("exoPlayer").apply { isAccessible = true }
    return field.get(service.get()) as ExoPlayer
  }

  /** [until], with the player's own thread done with each step of the clock before the next, however busy the machine is. */
  private fun untilPlayed(what: String, done: () -> Boolean) = until(what) {
    shadowOf(exoPlayer().playbackLooper).idle()
    done()
  }

  /** How many times the player behind the session went back to the start of its song by itself. */
  private fun countLaps(): () -> Int {
    var laps = 0
    exoPlayer().addListener(object : Player.Listener {
      override fun onPositionDiscontinuity(old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) {
        if (reason == Player.DISCONTINUITY_REASON_AUTO_TRANSITION && old.mediaItemIndex == new.mediaItemIndex) laps++
      }
    })
    return { laps }
  }

  /** Media3 tells a controller only the first of several laps alike, from the song's end to its start (#2775). */
  private fun everyLapIsHeard(repeat: Int = Player.REPEAT_MODE_ONE) {
    loadShort("good", repeat = repeat)
    val (controller, reasons) = hearReasons()
    val laps = countLaps()
    untilPlayed("four laps end") { laps() >= 4 }
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(List(4) { "repeat" }, reasons)
    controller.release()
  }

  private fun crossfade(overlapMs: Long, smart: Boolean) {
    CrossfadeLink.setSmart(smart, 0)
    CrossfadeLink.setOverlap(overlapMs)
  }

  @Test @Config(shadows = [TimedAudioTrack::class], instrumentedPackages = [MEDIA3_CLOCK])
  fun everyLapIsHeardWithCrossfadeOff() {
    crossfade(0, smart = false)
    everyLapIsHeard()
  }

  @Test @Config(shadows = [TimedAudioTrack::class], instrumentedPackages = [MEDIA3_CLOCK])
  fun everyLapIsHeardWithAFixedCrossfade() {
    crossfade(5_000, smart = false)
    everyLapIsHeard()
  }

  @Test @Config(shadows = [TimedAudioTrack::class], instrumentedPackages = [MEDIA3_CLOCK])
  fun everyLapIsHeardWithSmartCrossfade() {
    crossfade(5_000, smart = true)
    everyLapIsHeard()
  }

  @Test @Config(shadows = [TimedAudioTrack::class], instrumentedPackages = [MEDIA3_CLOCK])
  fun everyLapOfAOneSongQueueOnRepeatAllIsHeard() = everyLapIsHeard(Player.REPEAT_MODE_ALL)

  /**
   * The service tells of a lap at once and the controller hears of it a little later (#2775): with
   * lyric lines changing the title in the car all the while, its next word is of the new lap.
   */
  @Test @Config(shadows = [TimedAudioTrack::class], instrumentedPackages = [MEDIA3_CLOCK])
  fun theControllersNextWordAfterALapIsOfTheNewLap() {
    crossfade(0, smart = false)
    loadShort("good", repeat = Player.REPEAT_MODE_ONE)
    val controller = hearReasons().first
    val lyrics = AutoLyrics.state
    val wasOn = lyrics.on
    if (!wasOn) lyrics.toggle()
    lyrics.setCarConnected(true)
    var lapTold = false
    val next = mutableListOf<Pair<Long, Boolean>>()
    controller.addListener(object : Player.Listener {
      override fun onEvents(player: Player, events: Player.Events) {
        if (lapTold) next += player.currentPosition to player.isPlaying
        lapTold = false
      }
    })
    Repeats.session.listener = object : Repeats.Listener {
      override fun repeated(key: String) = Unit

      override fun lapPlays(key: String) {
        lapTold = true
      }
    }
    var line = 0
    untilPlayed("the controller speaks after four laps") {
      lyrics.showText("good", LyricsText("line ${line++}", null))
      next.size == 4
    }
    assertEquals(next.toString(), emptyList<Any>(), next.filter { (at, plays) -> at > 500 || !plays })
    lyrics.setCarConnected(false)
    if (!wasOn) lyrics.toggle()
    controller.release()
  }

  @Test @Config(shadows = [TimedAudioTrack::class], instrumentedPackages = [MEDIA3_CLOCK])
  fun pausingAndSeekingBackAreNoLapAndTurningRepeatOffEndsThem() {
    crossfade(0, smart = false)
    loadShort("good", "good2", repeat = Player.REPEAT_MODE_ONE)
    val (controller, reasons) = hearReasons()
    val laps = countLaps()
    untilPlayed("two laps end") { laps() >= 2 }
    controller.pause()
    untilPlayed("pauses") { !player.isPlaying }
    controller.seekTo(0)
    controller.play()
    untilPlayed("plays") { player.isPlaying }
    controller.repeatMode = Player.REPEAT_MODE_OFF
    untilPlayed("goes on") { player.currentMediaItem?.mediaId == "good2" }
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(listOf("repeat", "repeat", "auto"), reasons)
    controller.release()
  }

  /**
   * YT Music going off loads a stream held next again (#2748): what was loaded of it goes, and the
   * crossfade tells it from the one it opened (`CrossfadeHost.nextLoaded`), which a new cover isn't.
   */
  @Test fun aNextSongLoadedAgainDropsWhatWasLoaded() {
    load("good", "good2", playing = false)
    untilOn("good")
    // A local song loads the next one only with under a second of its own left.
    player.seekTo(59_500)
    until("the next song loads") { player.currentPosition == 59_500L && player.totalBufferedDuration > 1_500 }
    fun next() = player.currentTimeline.getWindow(1, Timeline.Window()).uid
    val loaded = next()
    val item = songFile(folder.root, "good2")
    player.replaceMediaItem(1, PlayerMediaItems.withArtwork(item, "/cover.jpg"))
    assertEquals(loaded, next())
    assertTrue(player.totalBufferedDuration > 1_500)
    File(folder.root, "good2").writeText("not music ".repeat(500))
    player.addMediaItem(2, item)
    player.removeMediaItem(1)
    assertNotEquals(loaded, next())
    until("what was loaded goes") { player.totalBufferedDuration <= 500 }
    assertEquals("good", player.currentMediaItem?.mediaId)
  }

  /**
   * YT Music going off or on turns Repeat off and on for a repeated stream (#2748): the lap loaded
   * ahead goes, the one playing goes on to its end, and only then does the next, opened again, fail.
   */
  @Test fun aLapLoadedAheadIsOpenedAgainAsRepeatGoesOffAndOn() = repeatGoesOffAndOnAt(59_050)

  /** What's left of the lap doesn't fill the audio output, which the lap after it no longer does. */
  @Test @Config(shadows = [FillingAudioTrack::class])
  fun theLapPlayingEndsWhenRepeatGoesOffAndOnInItsLastMoment() = repeatGoesOffAndOnAt(59_900)

  private fun repeatGoesOffAndOnAt(position: Long) {
    load("good", playing = false, repeat = Player.REPEAT_MODE_ONE)
    untilOn("good")
    player.seekTo(position)
    until("the next lap loads") { player.currentPosition == position && player.totalBufferedDuration > 1_500 }
    val controller = hearReasons().first
    val heard = mutableListOf<String>()
    player.addListener(object : Player.Listener {
      override fun onPositionDiscontinuity(old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) {
        heard += "from ${old.positionMs}"
      }

      override fun onPlayerError(error: PlaybackException) {
        heard += "fails"
      }
    })
    File(folder.root, "good").writeText("not music ".repeat(500))
    controller.repeatMode = Player.REPEAT_MODE_OFF
    controller.repeatMode = Player.REPEAT_MODE_ONE
    until("the lap loaded ahead goes") { player.totalBufferedDuration <= 1_000 }
    assertEquals(position, player.currentPosition)
    assertEquals(Player.REPEAT_MODE_ONE, player.repeatMode)
    assertEquals(emptyList<String>(), heard)
    player.play()
    until("the next lap fails") { player.playerError != null }
    assertEquals(listOf("from 60000", "fails"), heard)
    controller.release()
  }

  /**
   * The song playing stops as a stream does once YT Music is off. The failure is told to the
   * service's listener: the YouTube client that raises it doesn't load on the tests' Java 17.
   */
  private fun streamFails(playing: Boolean = true) {
    load("good#stream", playing = playing)
    untilOn("good#stream")
    val listener = PlaybackService::class.java.getDeclaredField("streamListener").apply { isAccessible = true }
    val cause = IOException(YtStreamFailure.DISABLED.message)
    (listener.get(service.get()) as Player.Listener)
      .onPlayerError(PlaybackException("Source error", cause, PlaybackException.ERROR_CODE_IO_UNSPECIFIED))
    // The session's player shows the pause on the main thread's next turn.
    shadowOf(Looper.getMainLooper()).idle()
    assertFalse(player.playWhenReady)
  }

  /** JS puts the downloaded file in the failed song's place. */
  private fun replaceWithFile() {
    player.setMediaItem(songFile(folder.root, "good#file"))
    player.prepare()
    StreamReconnectLink.onReplaced?.invoke("good#stream")
    untilOn("good#file")
  }

  @Test fun aStreamThatStoppedGoesOnFromItsFile() {
    streamFails()
    replaceWithFile()
    assertTrue(player.playWhenReady)
  }

  @Test fun aStreamThatFailedWhilePausedStaysPausedOnItsFile() {
    streamFails(playing = false)
    replaceWithFile()
    assertFalse(player.playWhenReady)
  }

  @Test fun aStreamTheOwnerPausedAfterItStoppedStaysPausedOnItsFile() {
    streamFails()
    StreamReconnectLink.onOwnerCommand?.invoke(false)
    replaceWithFile()
    assertFalse(player.playWhenReady)
  }

  @Test fun aStreamThatStoppedStaysPausedWhileAnotherAppPlays() {
    streamFails()
    val music = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build()
    shadowOf(service.get().getSystemService(AudioManager::class.java)).setActivePlaybackConfigurationsFor(listOf(music))
    replaceWithFile()
    assertFalse(player.playWhenReady)
  }
}
