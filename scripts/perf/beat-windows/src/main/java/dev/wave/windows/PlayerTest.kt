package dev.wave.windows

import android.app.Activity
import android.app.Instrumentation
import android.content.Context
import android.net.Uri
import android.os.Bundle
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.audio.ForwardingAudioSink
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.abs

/**
 * Where ExoPlayer puts a click in its own time, which the beats measured must share: the first
 * click of each file, from the start and after a seek. The PCM is caught before the speaker.
 */
@UnstableApi
class PlayerTest : Instrumentation() {
  override fun onCreate(arguments: Bundle?) {
    super.onCreate(arguments)
    start()
  }

  /** Takes the PCM in place of the speaker, as fast as it comes. */
  private class Tap(context: Context) : ForwardingAudioSink(DefaultAudioSink.Builder(context).build()) {
    private var rate = 0
    private var channels = 0
    private var ended = false
    private var atUs = CURRENT_POSITION_NOT_SET
    @Volatile var clickUs: Long? = null

    override fun configure(audioSinkConfig: AudioSink.AudioSinkConfig) {
      val format = audioSinkConfig.format
      check(format.pcmEncoding == C.ENCODING_PCM_16BIT)
      rate = format.sampleRate
      channels = format.channelCount
    }

    override fun handleBuffer(buffer: ByteBuffer, presentationTimeUs: Long, encodedAccessUnitCount: Int): Boolean {
      val pcm = buffer.duplicate().order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
      val loud = (0 until pcm.remaining()).firstOrNull { abs(pcm.get(it).toInt()) > 3000 }
      if (clickUs == null && loud != null) clickUs = presentationTimeUs + loud / channels * 1_000_000L / rate
      atUs = presentationTimeUs + pcm.remaining() / channels * 1_000_000L / rate
      buffer.position(buffer.limit())
      return true
    }

    override fun getCurrentPositionUs(sourceEnded: Boolean) = atUs
    override fun playToEndOfStream() { ended = true }
    override fun isEnded() = ended
    override fun hasPendingData() = false
    override fun play() = Unit
    override fun pause() = Unit
    override fun flush() {
      ended = false
      atUs = CURRENT_POSITION_NOT_SET
    }
  }

  /** The first click's place in the song, in ms, played from [fromMs]. */
  private fun click(file: File, fromMs: Long): Double? {
    val done = CountDownLatch(1)
    lateinit var tap: Tap
    lateinit var player: ExoPlayer
    runOnMainSync {
      tap = Tap(targetContext)
      val renderers = object : DefaultRenderersFactory(targetContext) {
        override fun buildAudioSink(context: Context, enableFloatOutput: Boolean, enableAudioOutputPlaybackParams: Boolean): AudioSink = tap
      }
      player = ExoPlayer.Builder(targetContext, renderers).build()
      player.addListener(object : Player.Listener {
        override fun onPlaybackStateChanged(state: Int) { if (state == Player.STATE_ENDED) done.countDown() }
        override fun onPlayerError(error: PlaybackException) = done.countDown()
      })
      player.setMediaItem(MediaItem.fromUri(Uri.fromFile(file)), fromMs)
      player.prepare()
      player.play()
    }
    done.await(60, TimeUnit.SECONDS)
    runOnMainSync { player.release() }
    // The renderer's time starts at a fixed offset, the same for every first song.
    return tap.clickUs?.let { (it - RENDERER_OFFSET_US) / 1000.0 }
  }

  override fun onStart() {
    val result = Bundle()
    val failures = mutableListOf<String>()
    for (name in listOf("pulse.m4a", "fragmented.m4a", "download-37.m4a", "download-41.m4a", "pulse.flac")) {
      val file = File(targetContext.cacheDir, name)
      context.assets.open(name).use { input -> file.outputStream().use { input.copyTo(it) } }
      val gap = when (name) { "pulse.flac" -> 400; "pulse.m4a", "fragmented.m4a" -> 625; else -> 500 }
      // Without an edit list the player plays the encoder's first packet too.
      val first = 250 + if (name == "fragmented.m4a") 1024.0 / 48 else 0.0
      for (fromMs in listOf(0L, 20_000L)) {
        // A seek opens between clicks: the next one is the first heard.
        val expected = first + (fromMs + gap - 1) / gap * gap
        val at = click(file, fromMs)
        result.putString("$name-$fromMs", "click=$at expected=$expected")
        if (at == null || abs(at - expected) > 4) failures.add("$name-$fromMs")
      }
      file.delete()
    }
    result.putString("failures", failures.joinToString())
    finish(if (failures.isEmpty()) Activity.RESULT_OK else Activity.RESULT_CANCELED, result)
  }

  private companion object {
    /** `MediaPeriodQueue.INITIAL_RENDERER_POSITION_OFFSET_US` in Media3 1.11.1. */
    const val RENDERER_OFFSET_US = 1_000_000_000_000L
    const val CURRENT_POSITION_NOT_SET = AudioSink.CURRENT_POSITION_NOT_SET
  }
}
