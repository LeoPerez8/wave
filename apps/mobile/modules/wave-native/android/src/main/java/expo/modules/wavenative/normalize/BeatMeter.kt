package expo.modules.wavenative.normalize

import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.PI
import kotlin.math.roundToLong

/** A single edge in player time, never a beat grid. Silence has no trim or beat. */
internal data class BeatEdge(
  val trimMs: Double?,
  val beatMs: Double?,
  val periodMs: Double?,
  val confidence: Double,
) {
  companion object { const val METHOD = 1 }
}

// #2439: for gapless MP3 with LAME's 576-sample delay Android already discards
// decoder priming, while ExoPlayer trims another 529 frames. No blanket MP3 offset.
internal fun beatCorrectionMs(mime: String, rate: Int, delay: Int): Double =
  if (mime == "audio/mpeg" && delay == 576) -529000.0 / rate else 0.0

/** After a seek the decoder can remove a packet of preroll. Count back from
 * the known, unpadded end instead of treating the seek timestamp as PCM zero.
 * An unindexed MP3 may have only a bitrate-based duration estimate. */
internal fun tailOriginMs(
  mime: String, rate: Int, durationMs: Double, delay: Int, padding: Int, frames: Long, seekMs: Double,
): Double? {
  if (mime != "audio/vorbis" && mime != "audio/mp4a-latm" && !(mime == "audio/mpeg" && delay > 0))
    return seekMs
  // AAC-LC edit lists may end mid-packet. Without explicit padding the
  // Android decoder emits all 1024 samples of the last access unit.
  val end = if (mime == "audio/mp4a-latm" && delay == 1024 && padding == 0) {
    val samples = (durationMs * rate / 1000).roundToLong()
    ((samples + 1023) / 1024) * 1024000.0 / rate
  } else durationMs
  val origin = end - (frames + delay + padding) * 1000.0 / rate
  return origin.takeIf { abs(it - seekMs) <= 150 }
}

/** Two milliseconds per bin. A rolling window also lets charging measure the
 * tail of a file already being decoded for loudness without keeping its PCM. */
internal class BeatMeter(private val rate: Int, private val channels: Int) {
  init { require(rate in 8000..384000 && channels in 1..32) }
  private val bins = 15000
  private val power = DoubleArray(bins)
  private val bass = DoubleArray(bins)
  private val low = DoubleArray(channels)
  private val alpha = 1 - exp(-2 * PI * 180 / rate)
  private var frames = 0L
  private var lastBin = -1L

  fun add(pcm: ByteBuffer, encoding: PcmEncoding) {
    val input = pcm.duplicate().order(ByteOrder.LITTLE_ENDIAN)
    val stride = channels * encoding.bytes
    var at = input.position()
    while (at <= input.limit() - stride) {
      val bin = frames++ * 500 / rate
      val i = (bin % bins).toInt()
      if (bin != lastBin) {
        power[i] = 0.0
        bass[i] = 0.0
        lastBin = bin
      }
      for (c in 0 until channels) {
        val x = sampleAt(input, at, encoding)
        at += encoding.bytes
        low[c] += alpha * (x - low[c])
        power[i] += x * x
        bass[i] += low[c] * low[c]
      }
    }
  }

  fun edge(tail: Boolean, originMs: Double): BeatEdge {
    val firstBin = maxOf(0L, lastBin + 1 - bins)
    val count = (lastBin + 1 - firstBin).toInt()
    fun at(i: Int) = ((firstBin + i) % bins).toInt()
    fun time(i: Int) = maxOf(0.0, originMs + (firstBin + i) * 2)
    // Discard levels below -30 dB relative to this window, or -60 dBFS.
    val gate = maxOf(power.max() * .001, rate * channels * 2e-9)
    val first = (0 until count).firstOrNull { power[at(it)] >= gate }
      ?: return BeatEdge(null, null, null, 0.0)
    val last = (count - 1 downTo first).first { power[at(it)] >= gate }
    val trim = time(if (tail) last + 1 else first)
    val lowHits = hits(first, last, bass, maxOf(gate * .01, bass.max() * .01), ::at)
    val lowBeat = estimate(lowHits, tail, trim, ::time)
    if (lowBeat.confidence >= .75) return lowBeat
    val full = estimate(hits(first, last, power, gate, ::at), tail, trim, ::time)
    return if (full.confidence > lowBeat.confidence) full else lowBeat
  }

  /** A transient rises above its preceding 50 ms. Ignore a drum's own ringing. */
  private inline fun hits(first: Int, last: Int, energy: DoubleArray, gate: Double, at: (Int) -> Int): List<Int> {
    val hits = mutableListOf<Int>()
    var sum = 0.0
    var previous = -100
    for (i in first..last) {
      val value = energy[at(i)]
      if (i - previous >= 100 && value >= gate && value > sum * .12) {
        hits.add(i)
        previous = i
      }
      sum += value
      if (i - first >= 25) sum -= energy[at(i - 25)]
    }
    return hits
  }

  private fun estimate(hits: List<Int>, tail: Boolean, trim: Double, time: (Int) -> Double): BeatEdge {
    val local = if (tail) hits.takeLast(13) else hits.take(13)
    if (local.size < 5) return BeatEdge(trim, null, null, 0.0)
    val gaps = local.zipWithNext { a, b -> (b - a) * 2.0 }
    val period = gaps.sorted()[gaps.size / 2]
    if (period !in 250.0..1000.0) return BeatEdge(trim, null, null, 0.0)
    val consistent = gaps.filter { abs(it - period) <= period * .05 }
    val confidence = consistent.size.toDouble() / gaps.size
    if (confidence < .75) return BeatEdge(trim, null, null, confidence)
    return BeatEdge(trim, time(if (tail) local.last() else local.first()), consistent.average(), confidence)
  }
}
