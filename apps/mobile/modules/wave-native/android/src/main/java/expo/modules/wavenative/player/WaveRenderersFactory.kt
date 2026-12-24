package expo.modules.wavenative.player

import android.content.Context
import android.media.AudioTrack
import android.os.Handler
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.Renderer
import androidx.media3.exoplayer.audio.AudioRendererEventListener
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.audio.MediaCodecAudioRenderer
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector

/**
 * The audio pipeline's hook for custom processing: Normalize Volume's
 * [GainStage] is one of [audioProcessors], and an equalizer (v2) would join it
 * without restructuring the player. Each player gets its own processors.
 */
@UnstableApi
class WaveRenderersFactory(
  context: Context,
  private val onOutput: (AudioTrack) -> Unit,
  private val timed: Boolean,
  private val audioProcessors: List<AudioProcessor> = emptyList(),
) : DefaultRenderersFactory(context) {
  /** The audio output opened last, until its song's last samples are read. Playback thread only. */
  private var output: AudioTrack? = null

  override fun buildAudioSink(
    context: Context,
    enableFloatOutput: Boolean,
    enableAudioTrackPlaybackParams: Boolean,
  ): AudioSink =
    DefaultAudioSink.Builder(context)
      .setEnableFloatOutput(enableFloatOutput)
      .setEnableAudioOutputPlaybackParameters(timed || enableAudioTrackPlaybackParams)
      .setAudioTrackProvider { config, attributes, session, ctx ->
        DefaultAudioSink.AudioTrackProvider.DEFAULT.getAudioTrack(config, attributes, session, ctx).also {
          output = it
          onOutput(it)
        }
      }
      .setAudioProcessors(audioProcessors.toTypedArray())
      .build()

  override fun buildAudioRenderers(
    context: Context,
    extensionRendererMode: Int,
    mediaCodecSelector: MediaCodecSelector,
    enableDecoderFallback: Boolean,
    audioSink: AudioSink,
    eventHandler: Handler,
    eventListener: AudioRendererEventListener,
    out: ArrayList<Renderer>,
  ) {
    out += object : MediaCodecAudioRenderer(
      context, codecAdapterFactory, mediaCodecSelector, enableDecoderFallback, eventHandler, eventListener, audioSink,
    ) {
      /**
       * An output plays nothing until its buffer is full or the player says no more comes. One
       * opened in a song's last half second (a seek, or the next song leaving the player as this one
       * ends) can't fill it, so while the next song didn't load, playback stood still there for good
       * (#2748). With every sample of the song read, what there is plays.
       */
      override fun render(positionUs: Long, elapsedRealtimeUs: Long) {
        super.render(positionUs, elapsedRealtimeUs)
        val track = output ?: return
        if (!hasReadStreamToEnd()) return
        output = null
        // A seek may have released it meanwhile: the next one is opened anew.
        runCatching { track.startThresholdInFrames = 1 }
      }
    }
  }
}
