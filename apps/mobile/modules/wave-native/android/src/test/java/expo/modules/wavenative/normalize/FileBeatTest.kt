package expo.modules.wavenative.normalize

import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import org.junit.Assert.*
import org.junit.Test

/**
 * Tails in player time, from a seek to the beat. The extractor is a stand-in that lands where
 * Android's do: on a sample in a plain file, on a fragment's start in a fragmented M4A, at 0 in
 * one without an index. Real codecs run in scripts/perf/beat-windows.
 */
class FileBeatTest {
  private val rate = 48000
  private val gap = 500
  private val seconds = 75

  /** A file of packets, whose sample [k] is at k * packet, [lead] samples before player time. */
  private class Track(val mime: String, val packet: Int, val samples: Long, val delay: Int = 0,
    val padding: Int = 0, val lead: Int = 0, val durationUs: Long)

  private fun us(samples: Long) = samples * 1_000_000 / rate

  /**
   * The edge measured after the seek lands on [landing], where the decoder drops [dropped]
   * samples. [realOff]: how far the sound is from the time the extractor reports, in samples.
   */
  private fun tail(track: Track, landing: Long, dropped: Int = 0, realOff: Long = 0, onSkip: () -> Unit = {}): BeatEdge? {
    var packet = landing
    val packets = (track.samples + track.packet - 1) / track.packet
    fun time() = us(packet * track.packet)
    val landed = time()
    val start = FileBeat.tailStart(track.durationUs, landed) {
      onSkip()
      if (++packet < packets) time() else -1
    }
    val from = packet * track.packet + realOff + dropped
    val frames = track.samples - from - track.padding
    val pcm = ByteBuffer.allocate(frames.toInt() * 2).order(ByteOrder.LITTLE_ENDIAN)
    for (i in 0 until frames) {
      val into = (from + i - track.lead - rate / 4).mod((gap * rate / 1000).toLong())
      pcm.putShort((if (into < 960) 22000 else 0).toShort())
    }
    pcm.flip()
    val meter = BeatMeter(rate, 1).apply { add(pcm, PcmEncoding.PCM_16BIT) }
    val origin = tailOriginMs(track.mime, rate, track.durationUs / 1000.0, track.delay, track.padding, frames,
      start / 1000.0, landed != start) ?: return null
    return meter.edge(true, origin + beatCorrectionMs(track.mime, rate, track.delay))
  }

  private fun assertOnTheBeat(edge: BeatEdge?, correctionMs: Double = 0.0) {
    assertTrue("$edge", edge!!.confidence >= .75)
    assertEquals(gap.toDouble(), edge.periodMs!!, 2.0)
    val beat = edge.beatMs!!
    val off = (beat - correctionMs - 250) / gap
    assertEquals("$edge", 0.0, abs(off - Math.round(off)) * gap, 4.0)
    assertEquals("$edge", seconds * 1000.0, beat, gap * 1.5)
  }

  /** The last packet that starts at or before the window's target. */
  private fun target(track: Track) = (track.durationUs - 30_500_000) * rate / 1_000_000 / track.packet

  private fun aac(delay: Int = 0, packets: Long = seconds * 48000L / 1024, durationUs: Long? = null) =
    (packets * 1024).let { Track("audio/mp4a-latm", 1024, it, delay, lead = delay, durationUs = durationUs ?: us(it)) }

  @Test fun aFragmentedM4aIsMeasuredFromTheWindowAndStaysInPlayerTime() {
    for (delay in listOf(0, 1024)) for (dropped in listOf(0, 704, 1024)) for (fragment in listOf(100L, 470L, 720L)) {
      val track = aac(delay)
      var skips = 0
      assertOnTheBeat(tail(track, target(track) / fragment * fragment, dropped) { skips++ })
      assertTrue("$skips", skips in 1..fragment)
    }
  }

  @Test fun aHeaderInMillisecondsDoesntMoveAFragmentedM4aByAPacket() {
    val exact = aac()
    for (extraUs in listOf(-900L, 0L, 900L)) {
      assertOnTheBeat(tail(aac(durationUs = exact.durationUs + extraUs), 940, 1024))
    }
  }

  @Test fun plainFilesAreReadFromWhereTheSeekLandsAsBefore() {
    val never = { fail("it skipped") }
    val samples = seconds * 48000L
    val flac = Track("audio/flac", 4096, samples, durationUs = us(samples))
    assertOnTheBeat(tail(flac, target(flac), onSkip = never))
    val vorbis = Track("audio/vorbis", 1024, samples, durationUs = us(samples))
    // A page starts up to a second early, and the decoder needs a packet to begin.
    for (early in listOf(0L, 20L, 45L)) assertOnTheBeat(tail(vorbis, target(vorbis) - early, 1024, onSkip = never))
    val m4a = aac(1024)
    for (dropped in listOf(0, 704, 1024)) assertOnTheBeat(tail(m4a, target(m4a), dropped, onSkip = never))
    val cbr = Track("audio/mpeg", 1152, samples, durationUs = us(samples))
    assertOnTheBeat(tail(cbr, target(cbr), onSkip = never))
  }

  @Test fun aVbrMp3WhoseSeekMissesIsPlacedByItsEndOrNotAtAll() {
    val samples = seconds * 48000L
    val track = Track("audio/mpeg", 1152, samples, 576, 1344, lead = 576, durationUs = us(samples))
    // Its index only has 100 points: the extractor says it's on target while the sound is not.
    for (offMs in listOf(-900, -300, -100, -40, 0, 40, 100, 300, 900)) {
      val edge = tail(track, target(track), realOff = offMs * 48L)
      if (abs(offMs) >= 300) assertNull("$offMs", edge)
      else assertOnTheBeat(edge, -529.0 / 48)
    }
  }

  @Test fun aSeekThatMissesByTooMuchFailsInsteadOfReadingTheSong() {
    val duration = 240_000_000L
    val target = duration - 30_500_000
    fun lands(at: Long): Result<Long> {
      var reads = 0
      return runCatching { FileBeat.tailStart(duration, at) { reads++; -1 } }.also {
        if (at < target - 30_000_000 || at > duration) assertEquals(0, reads)
      }
    }
    // No index, so the seek goes back to the start.
    assertTrue(lands(0).isFailure)
    assertTrue(lands(-1).isFailure)
    assertTrue(lands(target - 30_000_001).isFailure)
    assertTrue(lands(duration + 1).isFailure)
    // The samples ran out before the window.
    assertTrue(lands(target - 10_000_000).isFailure)
    assertEquals(target - 1_500_000, lands(target - 1_500_000).getOrThrow())
    assertEquals(target + 400_000, lands(target + 400_000).getOrThrow())
  }

  @Test(expected = FilePcm.Stop::class) fun aCancelledSkipStops() {
    FileBeat.tailStart(240_000_000, 200_000_000) { throw FilePcm.Stop() }
  }
}
