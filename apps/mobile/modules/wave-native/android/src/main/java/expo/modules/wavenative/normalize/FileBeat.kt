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
      if (tail) {
        require(duration > 0)
        if (duration > WINDOW_US + PREROLL_US) {
          extractor.seekTo(duration - WINDOW_US - PREROLL_US, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
          // Never turn a failed seek into a full-file scan.
          check(extractor.sampleTime in maxOf(0, duration - WINDOW_US - 2_000_000L)..duration)
        }
      }
      val startUs = maxOf(0, extractor.sampleTime)
      val padding = format.getInteger(MediaFormat.KEY_ENCODER_PADDING, 0)
      origin = {
        val start = if (!tail || startUs == 0L) 0.0 else
          tailOriginMs(mime, rate, duration / 1000.0, delay, padding, decoded, startUs / 1000.0)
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
