package expo.modules.wavenative.normalize

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.util.Log
import expo.modules.wavenative.log.WaveLog
import expo.modules.wavenative.player.NormalizeVolume
import java.io.File
import java.util.Locale
import kotlin.math.log10

/**
 * Normalize Volume's measurement of a Library file: decodes it and runs its PCM through
 * [LoudnessMeter]. Android's [MediaExtractor] reads every container the player plays from the
 * Library on Wave's minimum Android (MP3, FLAC, Ogg Vorbis, Ogg Opus, M4A, WAV), and the file is
 * decoded by the same platform decoder the player's renderer uses for its format; raw PCM skips
 * the decoder, as the player's does. Runs on the caller's thread, which should be a background
 * one ([expo.modules.wavenative.WaveNativeModule]'s meter thread).
 */
object FileLoudness {
  /** What measuring a file gave (`AudioMeasurement` in JS). */
  sealed interface Outcome {
    data class Measured(val loudness: Double, val peak: Double) : Outcome

    /** It couldn't be decoded, or holds nothing above the absolute gate (silence); [reason] names why, never the file. */
    data class Unmeasurable(val reason: String) : Outcome

    /** It couldn't be opened now: gone, or on storage that isn't mounted. */
    data object Unreadable : Outcome

    data object Cancelled : Outcome
  }

  fun measure(path: String, isCancelled: () -> Boolean): Outcome = measure(path, isCancelled, null)

  internal fun measure(path: String, isCancelled: () -> Boolean, edges: WholeEdges?): Outcome {
    val file = File(path)
    if (!file.isFile || !file.canRead()) return Outcome.Unreadable
    return try {
      var meter: LoudnessMeter? = null
      FilePcm.read(path, isCancelled) { _, format ->
        if (edges != null) {
          edges.correction = beatCorrectionMs(format.getString(MediaFormat.KEY_MIME).orEmpty(),
            format.getInteger(MediaFormat.KEY_SAMPLE_RATE), format.getInteger(MediaFormat.KEY_ENCODER_DELAY, 0))
        }
        FilePcm.Sink { pcm, encoding, rate, channels ->
          val active = meter ?: LoudnessMeter(rate, channels).also { meter = it }
          active.add(pcm, encoding)
          edges?.add(pcm, encoding, rate, channels)
          true
        }
      }
      meter?.result()?.let { Outcome.Measured(it.integratedLufs, it.samplePeak) }
        ?: Outcome.Unmeasurable("silent or unsupported PCM")
    } catch (_: FilePcm.Stop) {
      Outcome.Cancelled
    } catch (failure: Exception) {
      edges?.discard()
      Outcome.Unmeasurable(failure.javaClass.simpleName)
    }
  }

  /**
   * How a measurement went, in one line that never names the song: in logcat, and in the app log
   * as well when the file couldn't be measured.
   */
  fun report(outcome: Outcome) {
    val line = describe(outcome)
    runCatching {
      if (outcome is Outcome.Unmeasurable) WaveLog.w(NormalizeVolume.LOG_TAG, line) else Log.i(NormalizeVolume.LOG_TAG, line)
    }
  }

  internal fun describe(outcome: Outcome): String = when (outcome) {
    is Outcome.Measured ->
      String.format(Locale.ROOT, "Measured a song: %.1f LUFS, peak %.1f dBFS", outcome.loudness, 20 * log10(outcome.peak))
    is Outcome.Unmeasurable -> "Couldn't measure a song (${outcome.reason})"
    Outcome.Unreadable -> "Couldn't open a song to measure it"
    Outcome.Cancelled -> "Stopped measuring: Normalize Volume is off"
  }
}
