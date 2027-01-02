package expo.modules.wavenative.normalize

import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.log2
import kotlin.math.PI
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.roundToLong
import kotlin.math.sqrt

/** A single edge in player time, never a beat grid. Silence has no trim or beat. */
internal data class BeatEdge(
  val trimMs: Double?,
  val beatMs: Double?,
  val periodMs: Double?,
  val confidence: Double,
) {
  companion object {
    const val METHOD = 2

    /**
     * Kept in place of an edge this build can't measure, so the file isn't tried again until it
     * changes. It has no confidence, so no build reads it as an edge. Raise the number when
     * [FileBeat] learns to read more files: each failure gets one new try, and [METHOD], which
     * would measure every good edge again, stays.
     */
    const val FAILED = """{"failed":2}"""
  }
}

// #2439: for gapless MP3 with LAME's 576-sample delay Android already discards
// decoder priming, while ExoPlayer trims another 529 frames. No blanket MP3 offset.
internal fun beatCorrectionMs(mime: String, rate: Int, delay: Int): Double =
  if (mime == "audio/mpeg" && delay == 576) -529000.0 / rate else 0.0

/** After a seek the decoder can remove a packet of preroll. Count back from
 * the known, unpadded end instead of treating the seek timestamp as PCM zero.
 * An unindexed MP3 may have only a bitrate-based duration estimate. [fragmented]: the seek
 * landed on an M4A's fragment, which may have no edit list and so no delay. */
internal fun tailOriginMs(
  mime: String, rate: Int, durationMs: Double, delay: Int, padding: Int, frames: Long, seekMs: Double,
  fragmented: Boolean = false,
): Double? {
  if (mime != "audio/vorbis" && mime != "audio/mp4a-latm" && !(mime == "audio/mpeg" && delay > 0))
    return seekMs
  // AAC-LC edit lists may end mid-packet. Without explicit padding the
  // Android decoder emits all 1024 samples of the last access unit.
  val end = if (mime == "audio/mp4a-latm" && delay == 1024 && padding == 0) {
    val samples = (durationMs * rate / 1000).roundToLong()
    ((samples + 1023) / 1024) * 1024000.0 / rate
  } else if (mime == "audio/mp4a-latm" && fragmented && delay == 0 && padding == 0) {
    // Whole packets here too. A header in milliseconds may round the last one up by less than 1 ms.
    ceil((durationMs - 1) * rate / 1024000) * 1024000.0 / rate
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
  private val bands = Array(3) { DoubleArray(bins) }
  private val low = DoubleArray(channels)
  private val mid = DoubleArray(channels)
  private val lowAlpha = 1 - exp(-2 * PI * 180 / rate)
  private val midAlpha = 1 - exp(-2 * PI * 2500 / rate)
  private var frames = 0L
  private var lastBin = -1L

  fun add(pcm: ByteBuffer, encoding: PcmEncoding) {
    val input = pcm.duplicate().order(ByteOrder.LITTLE_ENDIAN)
    val stride = channels * encoding.bytes
    var at = input.position()
    val (bass, middle, treble) = bands
    while (at <= input.limit() - stride) {
      val bin = frames++ * 500 / rate
      val i = (bin % bins).toInt()
      if (bin != lastBin) {
        power[i] = 0.0
        for (band in bands) band[i] = 0.0
        lastBin = bin
      }
      for (c in 0 until channels) {
        val x = sampleAt(input, at, encoding)
        at += encoding.bytes
        low[c] += lowAlpha * (x - low[c])
        mid[c] += midAlpha * (x - mid[c])
        val m = mid[c] - low[c]
        val h = x - mid[c]
        power[i] += x * x
        bass[i] += low[c] * low[c]
        middle[i] += m * m
        treble[i] += h * h
      }
    }
  }

  fun edge(tail: Boolean, originMs: Double): BeatEdge {
    val firstBin = maxOf(0L, lastBin + 1 - bins)
    val count = (lastBin + 1 - firstBin).toInt()
    fun at(i: Int) = ((firstBin + i) % bins).toInt()
    fun time(bin: Double) = maxOf(0.0, originMs + (firstBin + bin) * 2)
    // Discard levels below -30 dB relative to this window, or -60 dBFS.
    val gate = maxOf(power.max() * .001, rate * channels * 2e-9)
    val first = (0 until count).firstOrNull { power[at(it)] >= gate }
      ?: return BeatEdge(null, null, null, 0.0)
    val end = (count - 1 downTo first).first { power[at(it)] >= gate } + 1
    val trim = time((if (tail) end else first).toDouble())
    // The pulse nearest the edge: 12 s of sound, in 10 ms hops.
    val hops = min(SPAN, (end - first) / HOP)
    val from = if (tail) end - hops * HOP else first
    val pulse = if (hops < MIN_SPAN) null else pulse(hops) { band, hop ->
      var sum = 0.0
      for (i in 0 until HOP) sum += bands[band][at(from + hop * HOP + i)]
      sum
    }
    if (pulse == null) return BeatEdge(trim, null, null, 0.0)
    if (pulse.confidence < CLEAR) return BeatEdge(trim, null, null, pulse.confidence)
    val fine = refine(pulse, hops * HOP, opens = !tail) { power[at(from + it)] + gate * .2 }
    // The pulse carries on to the edge itself, through a last chord or a pickup. A song cut on
    // the beat ends before it: nothing of that beat sounds.
    val beat = if (tail) fine.phase + floor((end - from - SOUNDING - fine.phase) / fine.period) * fine.period else fine.phase
    return BeatEdge(trim, time(from + beat), fine.period * 2, pulse.confidence)
  }

  /** Period and phase from the start of the span, in hops or bins. */
  private class Pulse(val period: Double, val phase: Double, val confidence: Double)

  /**
   * The strongest repeating pulse. Real drums, bass and voices attack between the
   * beats too, so gaps between attacks are never regular. Attacks in three bands add up
   * to one curve; its autocorrelation finds the period and a comb over it the phase.
   */
  private fun pulse(n: Int, energy: (Int, Int) -> Double): Pulse? {
    val onset = DoubleArray(n)
    for (band in bands.indices) {
      val levels = DoubleArray(n) { energy(band, it) }
      val floor = maxOf(levels.max() * 1e-4, 1e-9)
      val rise = DoubleArray(n)
      for (i in 1 until n) rise[i] = (ln(levels[i] + floor) - ln(levels[i - 1] + floor)).coerceIn(0.0, 3.0)
      val mean = rise.average()
      val spread = sqrt(rise.sumOf { (it - mean) * (it - mean) } / n)
      if (spread > 1e-6) for (i in 0 until n) onset[i] += rise[i] / spread
    }
    // Only what stands out of its surrounding half second, softened by a hop each way.
    val sums = DoubleArray(n + 1)
    for (i in 0 until n) sums[i + 1] = sums[i] + onset[i]
    val sharp = DoubleArray(n) { maxOf(0.0, onset[it] - (sums[min(n, it + 26)] - sums[maxOf(0, it - 25)]) / 51) }
    val curve = DoubleArray(n) {
      .5 * sharp[it] + .25 * (sharp[maxOf(0, it - 1)] + sharp[min(n - 1, it + 1)])
    }
    val mean = curve.average()
    val total = curve.sumOf { (it - mean) * (it - mean) }
    if (total < 1e-9) return null
    val lags = min(4 * LONGEST + 2, n - 100)
    val match = DoubleArray(lags) { lag ->
      var sum = 0.0
      for (i in lag until n) sum += (curve[i] - mean) * (curve[i - lag] - mean)
      sum / total * n / (n - lag)
    }
    fun matches(period: Double, vararg multiples: Int): Double {
      val known = multiples.filter { it * period < lags - 1 }
      return if (known.isEmpty()) 0.0 else known.sumOf { sample(match, it * period) } / known.size
    }
    var rough = 0.0
    var best = Double.NEGATIVE_INFINITY
    for (step in SHORTEST * 10..LONGEST * 10) {
      val period = step / 10.0
      val octaves = log2(period / 50) / .9
      val score = matches(period, 1, 2, 3, 4) * exp(-.5 * octaves * octaves)
      if (score > best) { best = score; rough = period }
    }
    var period = rough
    var phase = 0.0
    best = -1.0
    for (step in -37..37) {
      val candidate = (rough + step * .0004 * rough).coerceIn(SHORTEST.toDouble(), LONGEST.toDouble())
      var offset = 0.0
      while (offset < candidate) {
        val score = comb(offset, candidate, n - 1) { sample(curve, it) }
        if (score > best) { best = score; period = candidate; phase = offset }
        offset += .5
      }
    }
    return Pulse(period, phase, (CLEAR * matches(period, 1, 2, 4) / CLEAR_MATCH).coerceIn(0.0, 1.0))
  }

  /** From 10 ms hops to the 2 ms bin where the attacks on the pulse begin. */
  private fun refine(pulse: Pulse, n: Int, opens: Boolean, level: (Int) -> Double): Pulse {
    val sums = DoubleArray(n + 1)
    for (i in 0 until n) sums[i + 1] = sums[i] + level(i)
    // How much louder the 10 ms after a bin are than the 10 ms before it. A song's first
    // sound rises from silence; a window that starts mid-song knows nothing before it.
    val silence = HOP * sums[n] / n * 1e-3
    val rise = DoubleArray(n) {
      val after = sums[min(n, it + HOP)] - sums[it]
      val before = sums[it] - sums[maxOf(0, it - HOP)]
      if (!opens && it < HOP) 0.0 else maxOf(0.0, ln(after + silence) - ln(before + silence))
    }
    val coarse = pulse.period * HOP
    var best = -1.0
    var period = coarse
    var phase = pulse.phase * HOP
    for (step in -20..20) {
      val candidate = (coarse + step * .025).coerceIn(SHORTEST * HOP.toDouble(), LONGEST * HOP.toDouble())
      for (shift in -15..15) {
        // The first beat in the window, or right at its start.
        var offset = pulse.phase * HOP + shift
        offset = maxOf(0.0, offset - floor((offset + 2) / candidate) * candidate)
        val score = comb(offset, candidate, n - 1) { rise[it.roundToInt()] }
        if (score > best) { best = score; period = candidate; phase = offset }
      }
    }
    return Pulse(period, phase, pulse.confidence)
  }

  private inline fun comb(phase: Double, period: Double, last: Int, value: (Double) -> Double): Double {
    var sum = 0.0
    var count = 0
    var at = phase
    while (at <= last) {
      sum += value(at)
      count++
      at += period
    }
    return if (count == 0) 0.0 else sum / count
  }

  private fun sample(values: DoubleArray, at: Double): Double {
    val i = at.toInt()
    return if (i + 1 >= values.size) values.last() else values[i] + (at - i) * (values[i + 1] - values[i])
  }

  private companion object {
    /** Bins in a hop, and the hops looked at: 12 s at most, 3 s at least. */
    const val HOP = 5
    const val SPAN = 1200
    const val MIN_SPAN = 300

    /** How much of the last beat must sound for it to count, in bins: 20 ms. */
    const val SOUNDING = 10

    /** Periods looked for, in hops: 200 down to 60 BPM. */
    const val SHORTEST = 30
    const val LONGEST = 100

    /** The confidence a join needs, and the autocorrelation that earns it. */
    const val CLEAR = .75
    const val CLEAR_MATCH = .2
  }
}
