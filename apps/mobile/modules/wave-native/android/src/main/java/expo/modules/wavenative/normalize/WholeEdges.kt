package expo.modules.wavenative.normalize

import java.nio.ByteBuffer

/** Tee from the loudness pass. Freeze the head once, then roll the same 30 s meter to EOF. */
internal class WholeEdges(private val needHead: Boolean, private val needTail: Boolean) {
  var correction = 0.0
  private var meter: BeatMeter? = null
  private var head: BeatEdge? = null
  private var frames = 0L

  fun add(pcm: ByteBuffer, encoding: PcmEncoding, rate: Int, channels: Int) {
    if (!needTail && head != null) return
    val active = meter ?: BeatMeter(rate, channels).also { meter = it }
    val remaining = rate * 30L - frames
    val stride = encoding.bytes * channels
    val count = pcm.remaining() / stride
    if (needHead && head == null && count >= remaining) {
      val split = pcm.position() + remaining.toInt() * stride
      active.add(pcm.duplicate().apply { limit(split) }, encoding)
      head = active.edge(false, correction)
      if (needTail) active.add(pcm.duplicate().apply { position(split) }, encoding)
    } else {
      active.add(pcm, encoding)
    }
    frames += count
  }

  /** Nothing heard yet of a file whose PCM starts at [correction]. */
  fun restart(correction: Double) {
    discard()
    frames = 0
    this.correction = correction
  }

  /** A decoder error must not turn a partial file into a valid tail. */
  fun discard() {
    meter = null
    head = null
  }

  fun head() = if (needHead) head ?: meter?.edge(false, correction) else null
  fun tail() = if (needTail) meter?.edge(true, correction) else null
}
