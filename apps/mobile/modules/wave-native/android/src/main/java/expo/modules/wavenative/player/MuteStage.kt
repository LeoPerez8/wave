package expo.modules.wavenative.player

import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import java.nio.ByteBuffer

/** The session's mute switch, shared by both players during a crossfade. */
object PlaybackMute {
  @Volatile
  var muted: Boolean = false
}

/** Silences PCM after song gain, independently of the volume crossfade uses. */
@OptIn(UnstableApi::class)
class MuteStage(private val isMuted: () -> Boolean = { PlaybackMute.muted }) : BaseAudioProcessor() {
  override fun onConfigure(inputAudioFormat: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat =
    if (inputAudioFormat.encoding == C.ENCODING_PCM_16BIT) inputAudioFormat
    else AudioProcessor.AudioFormat.NOT_SET

  override fun queueInput(inputBuffer: ByteBuffer) {
    val position = inputBuffer.position()
    val limit = inputBuffer.limit()
    val output = replaceOutputBuffer(limit - position)
    if (isMuted()) {
      repeat((limit - position) / 2) { output.putShort(0) }
    } else {
      val samples = inputBuffer.asReadOnlyBuffer()
      samples.position(position)
      samples.limit(limit)
      output.put(samples)
    }
    inputBuffer.position(limit)
    output.flip()
  }
}
