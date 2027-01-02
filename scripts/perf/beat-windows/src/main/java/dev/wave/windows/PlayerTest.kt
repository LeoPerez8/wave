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
 * click of each file, from the start, opened in the middle, and after a seek while it plays. The PCM is caught before the speaker.
 */
@UnstableApi
class PlayerTest : Instrumentation() {
  override fun onCreate(arguments: Bundle?) {
    super.onCreate(arguments)
    start()
  }

  /**
   * Takes the PCM in place of the speaker, as fast as it comes, and times it as DefaultAudioSink
   * does: on from the first buffer, less the priming its TrimmingAudioProcessor drops.
   */
  private class Tap(context: Context, private var holds: Boolean) : ForwardingAudioSink(DefaultAudioSink.Builder(context).build()) {
    private var rate = 0
    private var channels = 0
    private var ended = false
    private var trim = 0
    private var startUs = CURRENT_POSITION_NOT_SET
    private var played = 0L
    private var atUs = CURRENT_POSITION_NOT_SET
    @Volatile var clickUs: Long? = null

    /** Counts down at the first click. A tap that [holds] then takes no more until the seek. */
    val heard = CountDownLatch(1)

    override fun configure(audioSinkConfig: AudioSink.AudioSinkConfig) {
      val format = audioSinkConfig.format
      check(format.pcmEncoding == C.ENCODING_PCM_16BIT)
      rate = format.sampleRate
      channels = format.channelCount
      trim = format.encoderDelay
    }

    override fun handleBuffer(buffer: ByteBuffer, presentationTimeUs: Long, encodedAccessUnitCount: Int): Boolean {
      if (holds && clickUs != null) return false
      val pcm = buffer.duplicate().order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
      val loud = (0 until pcm.remaining()).firstOrNull { abs(pcm.get(it).toInt()) > 3000 }
      if (startUs == CURRENT_POSITION_NOT_SET) startUs = presentationTimeUs
      val frames = pcm.remaining() / channels
      val dropped = minOf(trim, frames)
      if (clickUs == null && loud != null) clickUs = startUs + (played + loud / channels - dropped) * 1_000_000L / rate
      if (clickUs != null) heard.countDown()
      trim -= dropped
      played += frames - dropped
      atUs = startUs + played * 1_000_000L / rate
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
      if (holds && clickUs != null) {
        holds = false
        clickUs = null
      }
      ended = false
      atUs = CURRENT_POSITION_NOT_SET
      startUs = CURRENT_POSITION_NOT_SET
      played = 0
    }
  }

  /** The first click's place in the song, in ms, opened at [fromMs], or sought to it while the start plays. */
  private fun click(file: File, fromMs: Long, seeks: Boolean): Double? {
    val done = CountDownLatch(1)
    lateinit var tap: Tap
    lateinit var player: ExoPlayer
    runOnMainSync {
      tap = Tap(targetContext, seeks)
      val renderers = object : DefaultRenderersFactory(targetContext) {
        override fun buildAudioSink(context: Context, enableFloatOutput: Boolean, enableAudioOutputPlaybackParams: Boolean): AudioSink = tap
      }
      player = ExoPlayer.Builder(targetContext, renderers).build()
      player.addListener(object : Player.Listener {
        override fun onPlaybackStateChanged(state: Int) { if (state == Player.STATE_ENDED) done.countDown() }
        override fun onPlayerError(error: PlaybackException) = done.countDown()
      })
      player.setMediaItem(MediaItem.fromUri(Uri.fromFile(file)), if (seeks) 0 else fromMs)
      player.prepare()
      player.play()
    }
    try {
      if (seeks && tap.heard.await(30, TimeUnit.SECONDS)) runOnMainSync { player.seekTo(fromMs) }
      done.await(60, TimeUnit.SECONDS)
    } finally {
      runOnMainSync { player.release() }
    }
    // The renderer's time starts at a fixed offset, the same for every first song.
    return tap.clickUs?.let { (it - RENDERER_OFFSET_US) / 1000.0 }
  }

  override fun onStart() {
    val result = Bundle()
    val failures = mutableListOf<String>()
    val decoders = Decoders(result)
    for (name in listOf("pulse.m4a", "fragmented.m4a", "download-37.m4a", "download-41.m4a", "pulse.flac")) {
      if (!decoders.work(if (name == "pulse.m4a") "start" else "before $name")) break
      val file = File(targetContext.cacheDir, name)
      context.assets.open(name).use { input -> file.outputStream().use { input.copyTo(it) } }
      val gap = when (name) { "pulse.flac" -> 400; "pulse.m4a", "fragmented.m4a" -> 625; else -> 500 }
      // Without an edit list the player plays the encoder's first packet too.
      val first = 250 + if (name == "fragmented.m4a") 1024.0 / 48 else 0.0
      for ((fromMs, seeks) in listOf(0L to false, 20_000L to false, 20_000L to true)) {
        // A seek opens between clicks: the next one is the first heard.
        val expected = first + (fromMs + gap - 1) / gap * gap
        val at = click(file, fromMs, seeks)
        val key = "$name-$fromMs" + if (seeks) "-seek" else ""
        result.putString(key, "click=$at expected=$expected")
        if (at == null || abs(at - expected) > 4) failures.add(key)
      }
      file.delete()
    }
    if (!decoders.work("end")) failures.add("no decoder")
    result.putString("failures", failures.joinToString())
    finish(if (failures.isEmpty()) Activity.RESULT_OK else Activity.RESULT_CANCELED, result)
  }

  private companion object {
    /** `MediaPeriodQueue.INITIAL_RENDERER_POSITION_OFFSET_US` in Media3 1.11.1. */
    const val RENDERER_OFFSET_US = 1_000_000_000_000L
    const val CURRENT_POSITION_NOT_SET = AudioSink.CURRENT_POSITION_NOT_SET
  }
}
