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
