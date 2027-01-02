package expo.modules.wavenative.normalize

import android.media.MediaExtractor
import android.media.MediaFormat
import kotlin.math.abs
import kotlin.math.roundToLong

/**
 * Where a file's decoded PCM is in player time. [firstUs] is its first sample's time.
 *
 * AAC starts with encoder priming (36 ms in a YouTube download) the player never plays when the file
 * has an edit list: the extractor gives it a negative time. A plain M4A also names the priming to
 * the decoder ([delay]), which drops it. A download, fragmented, doesn't, so its PCM starts early
 * (#3455). [durationUs] may count the priming or not, by phone, so no AAC beat is placed by it.
 */
internal class TrackClock(
  private val mime: String, private val rate: Int, private val durationUs: Long,
  private val delay: Int, private val padding: Int, private val firstUs: Long,
) {
  private val aac = mime == "audio/mp4a-latm"
  private var lastUs = END
  private var packetUs = 0L
  private var landedUs = END
  private var fragmented = false
  private val targetUs = durationUs - WINDOW_US - PREROLL_US

  /**
   * Where to seek before the tail's own seek, to tell a fragmented file by where it lands; null when
   * nothing depends on it. A plain file lands within a packet of any time, and so may a fragment
   * that happens to start at the window, but hardly at this time as well. It's inside the window:
   * before it, a song barely longer than the window has only its first fragment.
   */
  val probeUs: Long? = (targetUs + PROBE_US)
    .takeIf { aac && firstUs in (END + 1)..-1 && PACKETS.any { offGrid(firstUs, it) <= HIDDEN } }

  /** The seek to [probeUs] landed at [timeUs]. */
  fun probed(timeUs: Long) {
    fragmented = timeUs < checkNotNull(probeUs) - NEAR_US
  }

  /** Player time of the first PCM frame when the file is decoded from its start. */
  val startMs: Double
    get() = if (aac && delay == 0 && firstUs in (END + 1)..-1) firstUs / 1000.0 else beatCorrectionMs(mime, rate, delay)

  /** The decoder was given the sample at [timeUs]. */
  fun fed(timeUs: Long) {
    if (lastUs != END) packetUs = timeUs - lastUs
    lastUs = timeUs
  }

  /**
   * Where the tail's window starts after a seek that [landed], in the extractor's time. A
   * fragmented M4A seeks to the start of a fragment only, seconds early: its samples up to
   * the window are passed over ([next] is the time of the one after, [END] when there is none),
   * which decodes nothing. Never turn a failed seek into a full-file scan.
   */
  fun tailStart(landed: Long, next: () -> Long): Long {
    val target = targetUs
    val lowest = if (firstUs == END) 0L else minOf(0L, firstUs)
    var at = landed
    landedUs = landed
    if (landed < target - NEAR_US) fragmented = true
    if (at in maxOf(lowest, target - SKIP_US) until target - EARLY_US) while (at in lowest until target) at = next()
    check(at in maxOf(lowest, target - EARLY_US)..durationUs) { "Tail seek landed outside the window" }
    return at
  }

  /** Player time of the first of [frames] decoded at [pcmRate] from the sample at [startUs] to the end. */
  fun tailOriginMs(startUs: Long, frames: Long, pcmRate: Int): Double? = when {
    startUs == minOf(0L, firstUs) -> startMs
    aac -> aacOriginMs(startUs, frames, pcmRate)
    else -> tailOriginMs(mime, rate, durationUs / 1000.0, delay, padding, frames, startUs / 1000.0)
      ?.plus(beatCorrectionMs(mime, rate, delay))
  }

  /**
   * Counts back from the end of the last packet: after a seek the decoder may drop its first. It
   * gives that last packet whole, even when the edit list ends inside it, less a known [padding].
   */
  private fun aacOriginMs(startUs: Long, frames: Long, pcmRate: Int): Double? {
    if (packetUs <= 0) return null
    // Times in whole milliseconds make a packet look up to 5% longer or shorter.
    val heard = packetUs * rate / 1_000_000.0
    val packet = PACKETS.minBy { abs(it - heard) }.takeIf { abs(it - heard) < it * .06 } ?: heard.roundToLong()
    // An extractor that leaves the edit list alone times the priming from zero.
    val primed = if (firstUs < 0) 0 else delay
    val shiftMs = primed * 1000.0 / rate
    val again = (missingUs(startUs, packet) ?: return null) / 1000.0
    val end = lastUs / 1000.0 + (packet - padding) * 1000.0 / rate - shiftMs - again
    val origin = end - frames * 1000.0 / pcmRate
    return origin.takeIf { abs(it - (startUs / 1000.0 - shiftMs - again)) <= 150 }
  }

  /**
   * What the times after the seek lack: 0, or [firstUs], or null when it can't be told, and no edge
   * is better than one 36 ms off. A download's index leaves the priming out of its fragments' times
   * already, and Android takes it out again after a seek past the first (MPEG4Extractor's
   * fragmentedRead). The samples are then off the grid of packets that starts at [firstUs].
   *
   * Android also cuts each index entry to whole microseconds, so a long song drifts off the grid: by
   * a sample in 20 fragments at most, so nearly two hours before [DRIFT]. Priming close to whole packets
   * hides it all, and the length can't tell either: Android may take the duration from that index.
   */
  private fun missingUs(startUs: Long, packet: Long): Long? {
    if (firstUs !in (END + 1)..-1 || landedUs == firstUs) return 0
    if (offGrid(firstUs, packet) <= HIDDEN) return if (fragmented) null else 0
    val once = offGrid(startUs - firstUs, packet)
    val twice = offGrid(startUs - 2 * firstUs, packet)
    // A file timed in milliseconds rounds every time here.
    if (minOf(once, twice) > if (firstUs % 1000 == 0L) 3 * DRIFT else DRIFT) return null
    return if (twice < once) firstUs else 0
  }

  /** How many samples [us] is from a whole number of packets. */
  private fun offGrid(us: Long, packet: Long) =
    (us * rate / 1_000_000.0).roundToLong().mod(packet).let { minOf(it, packet - it) }

  companion object {
    /** No sample: a real one can have a negative time, and MediaExtractor says -1 for none. */
    const val END = Long.MIN_VALUE
    const val WINDOW_US = 30_000_000L
    const val PREROLL_US = 500_000L

    /** Samples in an AAC packet, without and with SBR. */
    private val PACKETS = longArrayOf(960, 1024, 1920, 2048).toList()

    /** How far, in samples, a seek's time may be off the packets' grid. */
    private const val DRIFT = 32L

    /** Priming this close to whole packets, in samples, hides whether it was left out twice. */
    private const val HIDDEN = 4 * DRIFT

    /** Not a length fragments often have. */
    private const val PROBE_US = 2_300_000L

    /** Longer than any packet. */
    private const val NEAR_US = 100_000L

    /** How early a seek may land and still be decoded from there. */
    private const val EARLY_US = 1_500_000L

    /** How much is skipped to the window, undecoded. YouTube's fragments hold about 10 s. */
    private const val SKIP_US = 30_000_000L

    fun timeOf(extractor: MediaExtractor) = extractor.sampleTime.let { if (it == -1L) END else it }

    /** For a file whose [extractor] is still at its start. */
    fun of(extractor: MediaExtractor, format: MediaFormat) = TrackClock(
      checkNotNull(format.getString(MediaFormat.KEY_MIME)), format.getInteger(MediaFormat.KEY_SAMPLE_RATE),
      format.getLong(MediaFormat.KEY_DURATION, -1L), format.getInteger(MediaFormat.KEY_ENCODER_DELAY, 0),
      format.getInteger(MediaFormat.KEY_ENCODER_PADDING, 0), timeOf(extractor),
    )
  }
}
