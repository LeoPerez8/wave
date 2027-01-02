package expo.modules.wavenative.normalize

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import java.io.File
import java.io.FileNotFoundException

/** Just-in-time analysis never reads a stream, nor decodes through the middle of a long song. */
internal object FileBeat {
  private const val WINDOW_US = 30_000_000L
  private const val PREROLL_US = 500_000L

  /** How early a seek may land and still be decoded from there. */
  private const val EARLY_US = 1_500_000L

  /** How much is skipped to the window, undecoded. YouTube's fragments hold about 10 s. */
  private const val SKIP_US = 30_000_000L

  /**
   * Where the tail's window starts after a seek that [landed], in the extractor's time. A
   * fragmented M4A seeks to the start of a fragment only, seconds early: its samples up to
   * the window are passed over ([next] is the time of the one after, negative at the end), which
   * decodes nothing. Never turn a failed seek into a full-file scan.
   */
  fun tailStart(durationUs: Long, landed: Long, next: () -> Long): Long {
    val target = durationUs - WINDOW_US - PREROLL_US
    var at = landed
    if (at in maxOf(0, target - SKIP_US) until target - EARLY_US) while (at in 0 until target) at = next()
    check(at in maxOf(0, target - EARLY_US)..durationUs) { "Tail seek landed outside the window" }
    return at
  }

  /**
   * Whether [failure] is the file's own, so measuring it again would fail again. A file that
   * can't be opened now, a stop, or a phone short of decoders is tried again later.
   */
  fun lasting(failure: Exception, file: File): Boolean = when (failure) {
    is FilePcm.Stop, is FilePcm.NoDecoder, is FileNotFoundException -> false
    is MediaCodec.CodecException -> !failure.isTransient && !failure.isRecoverable &&
      failure.errorCode != MediaCodec.CodecException.ERROR_INSUFFICIENT_RESOURCE &&
      failure.errorCode != MediaCodec.CodecException.ERROR_RECLAIMED
    else -> true
  } && file.canRead()

  fun measure(path: String, tail: Boolean, cancelled: () -> Boolean): BeatEdge? {
    require(File(path).isAbsolute)
    var meter: BeatMeter? = null
    var origin: () -> Double? = { null }
    var decoded = 0L
    var remaining = -1L
    FilePcm.read(path, cancelled) { extractor, format ->
      val mime = checkNotNull(format.getString(MediaFormat.KEY_MIME))
      val rate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
      val delay = format.getInteger(MediaFormat.KEY_ENCODER_DELAY, 0)
      val duration = format.getLong(MediaFormat.KEY_DURATION, -1L)
      var skipped = false
      if (tail) {
        require(duration > 0)
        if (duration > WINDOW_US + PREROLL_US) {
          extractor.seekTo(duration - WINDOW_US - PREROLL_US, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
          val landed = extractor.sampleTime
          skipped = landed != tailStart(duration, landed) {
            if (cancelled()) throw FilePcm.Stop()
            if (extractor.advance()) extractor.sampleTime else -1
          }
        }
      }
      val startUs = maxOf(0, extractor.sampleTime)
      val padding = format.getInteger(MediaFormat.KEY_ENCODER_PADDING, 0)
      origin = {
        val start = if (!tail || startUs == 0L) 0.0 else
          tailOriginMs(mime, rate, duration / 1000.0, delay, padding, decoded, startUs / 1000.0, skipped)
        start?.plus(beatCorrectionMs(mime, rate, delay))
      }
      FilePcm.Sink { pcm, encoding, sampleRate, channels ->
        val active = meter ?: BeatMeter(sampleRate, channels).also {
          meter = it
          remaining = sampleRate * (if (tail) 34L else 30L)
        }
        val stride = channels * encoding.bytes
        val frames = pcm.remaining() / stride
        if (!tail && frames > remaining) pcm.limit(pcm.position() + remaining.toInt() * stride)
        active.add(pcm, encoding)
        decoded += frames
        remaining -= frames
        check(!tail || remaining > 0) { "Tail seek missed the end" }
        remaining > 0
      }
    }
    return meter?.edge(tail, origin() ?: return null)
  }
}
