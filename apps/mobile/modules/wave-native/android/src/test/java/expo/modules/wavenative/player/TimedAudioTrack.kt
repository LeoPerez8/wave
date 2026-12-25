package expo.modules.wavenative.player

import android.media.AudioTrack
import android.os.SystemClock
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.annotation.RealObject
import org.robolectric.shadows.ShadowAudioTrack

/**
 * The package of Media3's clock. A test that plays songs through has Robolectric instrument it: the
 * player smooths its position by `System.nanoTime()`, which is otherwise the machine's own clock.
 */
internal const val MEDIA3_CLOCK = "androidx.media3.common.util"

/**
 * An audio output that plays at its sample rate on the test's clock, as Android's does. Robolectric's
 * has played whatever is written at once, which takes a player through several short songs in one step.
 */
@Implements(AudioTrack::class)
class TimedAudioTrack : ShadowAudioTrack() {
  @RealObject private lateinit var track: AudioTrack
  private var played = 0L
  private var askedAtMs = 0L
  private var playing = false

  /** Not supported, as on some outputs: unanswered, it is a success at frame 0, which moves the player's position. */
  @Implementation
  protected fun native_get_timestamp(timestamp: LongArray): Int = AudioTrack.ERROR_INVALID_OPERATION

  @Implementation
  @Synchronized
  override fun getPlaybackHeadPosition(): Int {
    val now = SystemClock.uptimeMillis()
    val playsNow = track.playState == AudioTrack.PLAYSTATE_PLAYING
    if (playing && playsNow) played += (now - askedAtMs) * track.sampleRate / 1_000
    askedAtMs = now
    playing = playsNow
    played = minOf(played, super.getPlaybackHeadPosition().toLong())
    return played.toInt()
  }
}
