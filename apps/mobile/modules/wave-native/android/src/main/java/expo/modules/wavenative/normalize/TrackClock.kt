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
  private var earlyUs = 0L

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
    val target = durationUs - WINDOW_US - PREROLL_US
    val lowest = if (firstUs == END) 0L else minOf(0L, firstUs)
    var at = landed
    earlyUs = target - landed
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
    val packet = (packetUs * rate / 1_000_000.0).roundToLong()
    // An extractor that leaves the edit list alone times the priming from zero.
    val primed = if (firstUs < 0) 0 else delay
    val shiftMs = primed * 1000.0 / rate
    val again = if (primingLeftOutTwice(startUs, packet)) firstUs / 1000.0 else 0.0
    val end = lastUs / 1000.0 + (packet - padding) * 1000.0 / rate - shiftMs - again
    val origin = end - frames * 1000.0 / pcmRate
    return origin.takeIf { abs(it - (startUs / 1000.0 - shiftMs - again)) <= 150 }
  }

  /**
   * A download's index leaves the priming out of its fragments' times already, and Android takes
   * it out again after a seek past the first one (MPEG4Extractor's fragmentedRead). Its samples
   * are then off the grid of packets that starts at [firstUs]. Priming of whole packets hides that:
   * there, the song ends short of its duration. A plain M4A may too, but its seek lands on target.
   */
  private fun primingLeftOutTwice(startUs: Long, packet: Long): Boolean {
    if (firstUs !in (END + 1)..-1) return false
    fun onGrid(us: Long) = ((us * rate / 1_000_000.0).roundToLong() + 2).mod(packet) <= 4
    if (!onGrid(startUs - 2 * firstUs)) return false
    if (!onGrid(startUs - firstUs)) return true
    return earlyUs > packetUs && lastUs + packet * 1_000_000 / rate < durationUs - 10
  }

  companion object {
    /** No sample: a real one can have a negative time, and MediaExtractor says -1 for none. */
    const val END = Long.MIN_VALUE
    const val WINDOW_US = 30_000_000L
    const val PREROLL_US = 500_000L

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
