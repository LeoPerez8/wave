package expo.modules.wavenative.player

import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player

/**
 * The songs that failed since one last played to its end, each tried once: with every file
 * broken, passing over ends however the queue repeats. Songs are told apart by their file, as
 * a new lap or a song queued twice has other entry keys.
 */
class TriedSongs {
  private val failed = HashSet<String>()

  fun failed(song: String) {
    failed += song
  }

  /** Where in [songs] the first one after [current] not tried yet is; null: none is left. [wraps]: past the last comes the first. */
  fun next(songs: List<String>, current: Int, wraps: Boolean): Int? {
    val ahead = (current + 1 until songs.size) + (if (wraps) 0 until current else IntRange.EMPTY)
    return ahead.firstOrNull { songs[it] !in failed }
  }

  /** A song played to its end, or playback stopped: every song may be tried again. */
  fun clear() = failed.clear()
}

/** The entries the service passed a file over to, until the module hears of each move over the controller. */
class PassedOver {
  private val movedAtMs = HashMap<String, Long>()

  fun mark(key: String, nowMs: Long) {
    movedAtMs.values.removeAll { nowMs - it > WAIT_MS }
    movedAtMs[key] = nowMs
  }

  /** Whether the move to [key] passed a file over; true once per [mark]. */
  fun take(key: String?, nowMs: Long): Boolean {
    val at = movedAtMs.remove(key) ?: return false
    return nowMs - at <= WAIT_MS
  }

  companion object {
    /** Far longer than the controller takes to hear of a move. */
    private const val WAIT_MS = 2000L

    /** The service's moves, which the module reports as `error`. */
    val moves = PassedOver()
  }
}

/** What [UnplayableFiles] needs from [PlaybackService]. */
interface UnplayableFilesHost {
  /** The session's player: a crossfade's handoff changes which one it is. */
  val player: Player?

  fun streams(item: MediaItem?): Boolean

  /** Whether the song before still sounds, fading out: stopping now would cut it. */
  val fadingOut: Boolean

  /** Runs [block] on the main thread once the player's listeners have heard of the failure. */
  fun later(block: () -> Unit)

  /** The player is about to move to entry [key]. */
  fun passingTo(key: String)

  /** No song left opens: the player is about to pause. */
  fun stopping()
}

/**
 * Keeps the queue playing past a Library file that won't open or decode (#2644). An error leaves
 * the player idle, silent on whatever song it moves to until something prepares it again: a
 * playing one goes on to the next song not tried yet ([TriedSongs]) and pauses when there is
 * none, and a move the owner makes after a failure gets the player ready again, playing unless
 * the owner had paused it. It works without JS. A stream's failure is the service's own to handle.
 */
class UnplayableFiles(private val host: UnplayableFilesHost) : Player.Listener {
  private val tried = TriedSongs()

  /** The player is idle since a Library file's error. */
  private var failed = false

  /** This paused the player, not the owner: moving on plays again. */
  private var stopped = false

  /** Nothing is left to play but the song fading out. */
  private var stopsAfterFade = false

  /** Whether [error] is one the queue plays past: the file's own fault, not the audio output's, while playing. */
  fun passesOver(error: PlaybackException): Boolean {
    val player = host.player ?: return false
    return player.playWhenReady && !host.streams(player.currentMediaItem) && error.errorCode in FILE_ERRORS
  }

  /** The owner pressed play or pause: the pause is theirs from now on. */
  fun ownerPlayedOrPaused() {
    stopped = false
  }

  /** A crossfade's handoff: the song before all but ended, and another player plays. */
  fun handedOver() {
    failed = false
    stopped = false
    tried.clear()
  }

  fun fadeEnded() {
    if (!stopsAfterFade) return
    host.later {
      val player = host.player
      if (stopsAfterFade && player != null && failed && player.playWhenReady) stop(player)
    }
  }

  override fun onPlayerError(error: PlaybackException) {
    val player = host.player ?: return
    failed = !host.streams(player.currentMediaItem)
    if (!passesOver(error)) return
    player.currentMediaItem?.let { tried.failed(fileOf(it)) }
    host.later { moveOn(error) }
  }

  private fun moveOn(error: PlaybackException) {
    val player = host.player ?: return
    // The owner moved, paused or retried meanwhile.
    if (player.playerError !== error || !player.playWhenReady) return
    val songs = (0 until player.mediaItemCount).map { fileOf(player.getMediaItemAt(it)) }
    val next = tried.next(songs, player.currentMediaItemIndex, player.repeatMode == Player.REPEAT_MODE_ALL)
    if (next != null) {
      host.passingTo(player.getMediaItemAt(next).mediaId)
      player.seekToDefaultPosition(next)
    } else if (host.fadingOut) {
      stopsAfterFade = true
    } else {
      stop(player)
    }
  }

  private fun stop(player: Player) {
    host.stopping()
    player.pause()
    stopped = true
  }

  /** The player moved after a failure: it loads the song it is on now. */
  private fun recover() {
    val player = host.player ?: return
    if (!failed) return
    val plays = stopped
    player.prepare()
    if (plays) player.play()
  }

  override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
    stopsAfterFade = false
    when (reason) {
      Player.MEDIA_ITEM_TRANSITION_REASON_AUTO, Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT -> tried.clear()
      Player.MEDIA_ITEM_TRANSITION_REASON_SEEK -> recover()
    }
  }

  /** Previous with nothing before the song, or late in it, goes back to its start without a transition. */
  override fun onPositionDiscontinuity(oldPosition: Player.PositionInfo, newPosition: Player.PositionInfo, reason: Int) {
    val within = PlayerEvents.isSeekWithinItem(reason, oldPosition.mediaItem?.mediaId, newPosition.mediaItem?.mediaId)
    if (within && newPosition.positionMs == 0L) recover()
  }

  override fun onPlaybackStateChanged(playbackState: Int) {
    if (playbackState != Player.STATE_IDLE) failed = false
  }

  override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
    stopped = false
    stopsAfterFade = false
    if (!playWhenReady) tried.clear()
  }

  private fun fileOf(item: MediaItem): String = item.localConfiguration?.uri?.toString() ?: item.mediaId

  private companion object {
    /** Media3's reading (2xxx), parsing (3xxx) and decoding (4xxx) errors. */
    val FILE_ERRORS = 2000..4999
  }
}
