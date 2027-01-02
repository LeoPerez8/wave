package expo.modules.wavenative.normalize

import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import java.io.IOException
import java.nio.ByteBuffer

/** Shared frame decoder. A consumer returns false once its window is full. */
internal object FilePcm {
  fun interface Sink {
    fun add(buffer: ByteBuffer, encoding: PcmEncoding, rate: Int, channels: Int): Boolean
  }

  /** [fed] hears the time of each compressed sample the decoder is given. */
  fun read(
    path: String, cancelled: () -> Boolean, fed: (Long) -> Unit = {}, window: (MediaExtractor, MediaFormat) -> Sink,
  ) {
    val extractor = MediaExtractor()
    try {
      extractor.setDataSource(path)
      val track = (0 until extractor.trackCount).first {
        extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true
      }
      extractor.selectTrack(track)
      val format = extractor.getTrackFormat(track)
      val sink = window(extractor, format)
      if (format.getString(MediaFormat.KEY_MIME) == "audio/raw") {
        readRaw(extractor, format, cancelled, sink)
      } else {
        decode(extractor, format, cancelled, fed, sink)
      }
    } finally {
      extractor.release()
    }
  }

  /** A decoder handing back nothing for this long has stalled: the file is taken as undecodable. */
  private const val STALL_NS = 15_000_000_000L
  private const val DEQUEUE_US = 10_000L

  /** Room for the largest compressed frame the formats played here have (a 24-bit FLAC frame). */
  private const val MIN_INPUT_BYTES = 256 * 1024

  /**
   * More decoded audio than twice the file's length, and a minute, means the decode is going
   * round in circles (a broken file, or an extractor that repeats itself): undecodable.
   */
  private const val SLACK_US = 60_000_000L

  class Stop : Exception()

  /** The phone has no decoder to give now, or lost the one in use, which says nothing about the file. */
  class NoDecoder(cause: Exception) : Exception(cause)

  /** `android::DEAD_OBJECT`: Android's codec service died, or took the decoder back. */
  private const val DEAD_OBJECT = -32

  /** Android reports the death once. After that the codec only says it's in no state to be used. */
  private fun decoderDied(failure: IllegalStateException) =
    if (failure is MediaCodec.CodecException) failure.errorCode == DEAD_OBJECT
    else failure.stackTrace.firstOrNull()?.className == "android.media.MediaCodec"

  /** PCM a WAV holds, straight from the file. */
  private fun readRaw(extractor: MediaExtractor, format: MediaFormat, isCancelled: () -> Boolean, sink: Sink) {
    val encoding = encodingOf(format) ?: return
    val rate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
    val channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
    val budget = FrameBudget(format, rate)
    val buffer = ByteBuffer.allocateDirect(maxOf(MIN_INPUT_BYTES, inputSize(format)))
    while (true) {
      if (isCancelled()) throw Stop()
      val size = extractor.readSampleData(buffer, 0)
      if (size < 0) break
      buffer.position(0)
      buffer.limit(size)
      if (!sink.add(buffer, encoding, rate, channels)) break
      budget.spend(size / (encoding.bytes * channels))
      extractor.advance()
    }
  }

  /** A compressed file through the platform decoder for its format. */
  private fun decode(
    extractor: MediaExtractor, format: MediaFormat, isCancelled: () -> Boolean, fed: (Long) -> Unit, sink: Sink,
  ) {
    val mime = format.getString(MediaFormat.KEY_MIME) ?: return
    format.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, maxOf(MIN_INPUT_BYTES, inputSize(format)))
    val codec = try {
      MediaCodec.createDecoderByType(mime)
    } catch (e: IOException) {
      throw NoDecoder(e)
    }
    try {
      codec.configure(format, null, null, 0)
      codec.start()
      val info = MediaCodec.BufferInfo()
      var rate = 0
      var budget: FrameBudget? = null
      var encoding = PcmEncoding.PCM_16BIT
      var channels = 0
      var inputEnded = false
      var lastProgress = System.nanoTime()
      while (true) {
        if (isCancelled()) throw Stop()
        check(!Thread.currentThread().isInterrupted && System.nanoTime() - lastProgress < STALL_NS) { "Decoder stalled" }
        if (!inputEnded) {
          val input = codec.dequeueInputBuffer(DEQUEUE_US)
          if (input >= 0) {
            val buffer = checkNotNull(codec.getInputBuffer(input))
            val size = extractor.readSampleData(buffer, 0)
            if (size < 0) {
              codec.queueInputBuffer(input, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
              inputEnded = true
            } else {
              val timeUs = extractor.sampleTime
              codec.queueInputBuffer(input, 0, size, timeUs, 0)
              fed(timeUs)
              extractor.advance()
            }
          }
        }
        val output = codec.dequeueOutputBuffer(info, DEQUEUE_US)
        if (output == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
          check(budget == null) { "The decoder changed its output mid-file" }
          encoding = encodingOf(codec.outputFormat) ?: return
        } else if (output >= 0) {
          lastProgress = System.nanoTime()
          if (info.size > 0) {
            val pcm = checkNotNull(codec.getOutputBuffer(output))
            pcm.position(info.offset)
            pcm.limit(info.offset + info.size)
            if (budget == null) {
              rate = codec.outputFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE)
              channels = codec.outputFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
              budget = FrameBudget(format, rate)
            }
            if (!sink.add(pcm, encoding, rate, channels)) {
              codec.releaseOutputBuffer(output, false)
              break
            }
            budget.spend(info.size / (encoding.bytes * channels))
          }
          codec.releaseOutputBuffer(output, false)
          if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
        }
      }
    } catch (e: IllegalStateException) {
      throw if (decoderDied(e)) NoDecoder(e) else e
    } finally {
      runCatching { codec.stop() }
      codec.release()
    }
  }

  /** The frames a file's PCM may run to ([SLACK_US]); no limit when it doesn't say how long it is. */
  private class FrameBudget(format: MediaFormat, rate: Int) {
    private var left = if (format.containsKey(MediaFormat.KEY_DURATION)) {
      (2 * format.getLong(MediaFormat.KEY_DURATION) + SLACK_US) * rate / 1_000_000
    } else {
      Long.MAX_VALUE
    }

    fun spend(frames: Int) {
      left -= frames
      check(left >= 0) { "Decoded more audio than the file holds" }
    }
  }

  private fun inputSize(format: MediaFormat): Int =
    if (format.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) format.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE) else 0

  /** The layout of a format's PCM; null for one the meter doesn't read. Without a word, 16-bit. */
  private fun encodingOf(format: MediaFormat): PcmEncoding? {
    val encoding = if (format.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
      format.getInteger(MediaFormat.KEY_PCM_ENCODING)
    } else {
      AudioFormat.ENCODING_PCM_16BIT
    }
    return when (encoding) {
      AudioFormat.ENCODING_PCM_8BIT -> PcmEncoding.PCM_8BIT
      AudioFormat.ENCODING_PCM_16BIT -> PcmEncoding.PCM_16BIT
      AudioFormat.ENCODING_PCM_24BIT_PACKED -> PcmEncoding.PCM_24BIT
      AudioFormat.ENCODING_PCM_32BIT -> PcmEncoding.PCM_32BIT
      AudioFormat.ENCODING_PCM_FLOAT -> PcmEncoding.FLOAT
      else -> null
    }
  }
}
