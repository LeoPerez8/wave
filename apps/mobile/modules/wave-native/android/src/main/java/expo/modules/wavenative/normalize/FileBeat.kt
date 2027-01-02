package expo.modules.wavenative.normalize

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import java.io.File
import java.io.FileNotFoundException

/** Just-in-time analysis never reads a stream, nor decodes through the middle of a long song. */
internal object FileBeat {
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
    var clock: TrackClock? = null
    var decoded = 0L
    var decodedRate = 1
    var remaining = -1L
    FilePcm.read(path, cancelled, { clock?.fed(it) }) { extractor, format ->
      val time = TrackClock.of(extractor, format).also { clock = it }
      meter = null
      decoded = 0L
      if (tail) {
        val duration = format.getLong(MediaFormat.KEY_DURATION, -1L)
        require(duration > 0)
        val target = duration - TrackClock.WINDOW_US - TrackClock.PREROLL_US
        if (target > 0) {
          time.probeUs?.let {
            extractor.seekTo(it, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
            time.probed(TrackClock.timeOf(extractor))
          }
          extractor.seekTo(target, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
          time.tailStart(TrackClock.timeOf(extractor)) {
            if (cancelled()) throw FilePcm.Stop()
            if (extractor.advance()) TrackClock.timeOf(extractor) else TrackClock.END
          }
        }
        val startUs = TrackClock.timeOf(extractor)
        origin = { time.tailOriginMs(startUs, decoded, decodedRate) }
      } else {
        origin = { time.startMs }
      }
      FilePcm.Sink { pcm, encoding, sampleRate, channels ->
        val active = meter ?: BeatMeter(sampleRate, channels).also {
          meter = it
          decodedRate = sampleRate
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
