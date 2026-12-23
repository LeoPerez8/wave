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

/** How the player got to an entry: from entry [from], for the reason [by] ([PlayerEvents.transitionReason]). */
data class Arrival(val from: String?, val by: String)

/**
 * The service's moves past a file that failed, until the module hears of each over the
 * controller. The controller can hear late: a song ends, the next one's file fails, and all it
 * sees is the move from the song that ended to the one after the broken file (#2743).
 */
class PassedOver {
  /** The move past entry [failed], which the player had [arrived] at; [before]: the one that took it there. */
  private class Move(val failed: String?, val arrived: Arrival, val before: Move?, val atMs: Long)

  private val moves = HashMap<String, Move>()

  /** The player goes on to [key] from [failed], which it had [arrived] at. */
  fun mark(key: String, failed: String?, arrived: Arrival, nowMs: Long) {
    moves.values.removeAll { nowMs - it.atMs > WAIT_MS }
    moves[key] = Move(failed, arrived, moves[failed], nowMs)
  }

  /**
   * Why the player left [heard], the entry the controller last had it on, when it's heard to move
   * to [key] past a file: `error` when [heard] is the file that failed, else how the player left
   * it before. Null when the move passed none over; said once per [mark].
   */
  fun take(key: String?, heard: String?, nowMs: Long): String? {
    var move: Move? = moves.remove(key)?.takeIf { nowMs - it.atMs <= WAIT_MS } ?: return null
    while (move != null && move.failed != heard) {
      if (move.arrived.from == heard && move.before?.failed != heard) return move.arrived.by
      move = move.before
    }
    return ERROR
  }

  /**
   * The same for a jump from entry [from] to [to] that is no item change to the controller: with
   * Repeat All, the song after [heard] broke and the player is back on [heard] before the
   * controller hears of either move. Null for any other jump.
   */
  fun takeReturn(from: String?, to: String?, heard: String?, nowMs: Long): String? =
    if (from == to || to != heard) null else take(to, heard, nowMs)

  companion object {
    /** Far longer than the controller takes to hear of a move. */
    private const val WAIT_MS = 2000L

    private const val ERROR = "error"

    /** The service's moves, for the module. */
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

  /** The player is about to move to entry [key] from [failed], which it had [arrived] at. */
  fun passingTo(key: String, failed: String?, arrived: Arrival)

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

  /** The entry the player is on, and how it got there. */
  private var on: String? = null
  private var arrived = Arrival(null, "playlist")

  private fun arrive(key: String?, by: String) {
    if (key != on) arrived = Arrival(on, by)
    on = key
  }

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
    arrive(host.player?.currentMediaItem?.mediaId, "crossfade")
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
      host.passingTo(player.getMediaItemAt(next).mediaId, on, arrived)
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
    arrive(mediaItem?.mediaId, PlayerEvents.transitionReason(reason))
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
