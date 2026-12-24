package expo.modules.wavenative.player

import android.media.AudioTrack
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.annotation.RealObject
import org.robolectric.shadows.ShadowAudioTrack

/**
 * An audio output that plays nothing, as Android's does, until its start threshold is written (its
 * whole buffer, unless set) or it is told that no more comes. Robolectric's plays from the first byte.
 */
@Implements(AudioTrack::class)
class FillingAudioTrack : ShadowAudioTrack() {
  @RealObject private lateinit var track: AudioTrack
  @Volatile private var threshold: Int? = null

  @Implementation
  protected fun native_setStartThresholdInFrames(frames: Int): Int = frames.also { threshold = it }

  @Implementation
  override fun getPlaybackHeadPosition(): Int {
    val written = super.getPlaybackHeadPosition()
    val filled = written >= (threshold ?: track.bufferSizeInFrames)
    return if (filled || track.playState == AudioTrack.PLAYSTATE_STOPPED) written else 0
  }
}
