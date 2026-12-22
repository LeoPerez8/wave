package expo.modules.wavenative.player

import android.media.AudioTimestamp
import android.media.AudioTrack
import kotlin.math.abs
import kotlin.math.roundToLong

/** Presentation frames from the newly opened deck begin at its exact seek
 * target. The session deck may have played many items on one AudioTrack:
 * use its media position for song time, its timestamp for clock health. */
data class OutputStamp(val route: Int, val elapsedMs: Long)

internal class OutputClock {
  @Volatile var track: AudioTrack? = null
  private val stamp = AudioTimestamp()
  private var previous: AudioTrack? = null
  private var frames = 0L
  private var nanos = 0L

  /** The song's position, as exact as the output's own clock ([SongPosition]). */
  val song = SongPosition()

  fun sample(): OutputStamp? = runCatching {
    val audio = track ?: return null
    if (audio.playState != AudioTrack.PLAYSTATE_PLAYING || !audio.getTimestamp(stamp) ||
      stamp.framePosition <= 0 || audio.sampleRate <= 0) return null
    val age = (System.nanoTime() - stamp.nanoTime) / 1e6
    val reset = previous === audio && (stamp.framePosition < frames || stamp.nanoTime < nanos)
    previous = audio
    frames = stamp.framePosition
    nanos = stamp.nanoTime
    if (reset || abs(age) > 200) return null
    val route = audio.routedDevice?.id ?: return null
    OutputStamp(route, (frames * 1000.0 / audio.sampleRate + age * audio.playbackParams.speed).roundToLong())
  }.getOrNull()
}

/**
 * Where a song is, between the player's own reports. ExoPlayer's position only moves when its
 * playback thread wakes, every quarter of a second to a second, which is too coarse to land on a
 * beat. The output's clock runs smoothly, but counts from when the output opened, not from the
 * song's start. A report can only be old, never ahead, so the largest distance between the two
 * over the last seconds is the closest to the true one; older ones may hold a timestamp gone
 * wrong. Once the song's last samples are written the output gives no more timestamps while it
 * plays them out: real time carries its clock on from the last one. A pause, a seek or a change of
 * speed parts the clocks, so the player's owner calls [reset] at each.
 */
internal class SongPosition {
  /** When each distance was seen, and the distance. */
  private val seen = ArrayDeque<Pair<Long, Long>>()
  private var output = 0L
  private var outputAtMs = 0L
  private var stamped = false

  fun at(reportedMs: Long, outputMs: Long?, nowMs: Long, playing: Boolean): Long {
    if (!playing) {
      reset()
      return reportedMs
    }
    if (outputMs == null && seen.isEmpty()) {
      // No timestamp since the reset: real time alone, until the first one.
      stamped = false
      output = 0
      outputAtMs = nowMs
    } else if (outputMs != null && !stamped) {
      stamped = true
      reset()
    }
    val clock = outputMs ?: (output + nowMs - outputAtMs)
    // The output restarted (a seek), or the player moved to another song on the same output.
    if (outputMs != null && outputMs < output || seen.isNotEmpty() && seen.maxOf { it.second } + clock - reportedMs > STALE_MS) reset()
    if (outputMs != null) {
      output = outputMs
      outputAtMs = nowMs
      while (seen.isNotEmpty() && nowMs - seen.first().first > WINDOW_MS) seen.removeFirst()
    }
    seen.addLast(nowMs to reportedMs - clock)
    return seen.maxOf { it.second } + clock
  }

  fun reset() = seen.clear()

  private companion object {
    /** Older than any report the player leaves standing while it plays. */
    const val STALE_MS = 1500L

    /** How far back distances count. */
    const val WINDOW_MS = 4000L
  }
}
