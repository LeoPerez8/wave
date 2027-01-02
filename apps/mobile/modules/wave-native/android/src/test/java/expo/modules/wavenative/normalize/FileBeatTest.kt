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

  /**
   * A file of packets. [first] is the sample time of its first packet; [lead], how many samples
   * of its PCM the player drops (encoder priming) or the decoder does ([delay]).
   */
  private class Track(val mime: String, val packet: Int, val samples: Long, val delay: Int = 0,
    val padding: Int = 0, val lead: Int = 0, val first: Int = 0, val durationUs: Long)

  private fun us(samples: Long) = Math.floorDiv(samples * 1_000_000, rate.toLong())

  /**
   * The edge measured after the seek lands on [landing], where the decoder drops [dropped]
   * samples. [realOff]: how far the sound is from the time the extractor reports, in samples.
   * [seekOff]: how far off the times are after the seek, for the extractor itself.
   * [probedEarlyUs]: how early the other seek lands, when the clock asks for one.
   */
  private fun tail(track: Track, landing: Long, dropped: Int = 0, realOff: Long = 0, seekOff: Int = 0,
    probedEarlyUs: Long = 0, onSkip: () -> Unit = {}): BeatEdge? {
    var packet = landing
    val packets = (track.samples + track.packet - 1) / track.packet
    fun time(at: Long) = us(at * track.packet + track.first + seekOff)
    val clock = TrackClock(track.mime, rate, track.durationUs, track.delay, track.padding, us(track.first.toLong()))
    clock.probeUs?.let { clock.probed(it - probedEarlyUs) }
    val start = clock.tailStart(time(packet)) {
      onSkip()
      if (++packet < packets) time(packet) else TrackClock.END
    }
    for (k in packet until packets) clock.fed(time(k))
    val from = packet * track.packet + realOff + dropped
    val meter = BeatMeter(rate, 1)
    val frames = play(track, from, meter)
    return meter.edge(true, clock.tailOriginMs(start, frames, rate) ?: return null)
  }

  /** Feeds [meter] the PCM from sample [from] to the end: a click every [gap], 250 ms in. */
  private fun play(track: Track, from: Long, meter: BeatMeter): Long {
    val frames = track.samples - from - track.padding
    val pcm = ByteBuffer.allocate(frames.toInt() * 2).order(ByteOrder.LITTLE_ENDIAN)
    for (i in 0 until frames) {
      val into = (from + i - track.lead - rate / 4).mod((gap * rate / 1000).toLong())
      pcm.putShort((if (into < 960 && from + i >= track.lead) 22000 else 0).toShort())
    }
    pcm.flip()
    meter.add(pcm, PcmEncoding.PCM_16BIT)
    return frames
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

  private val packets = seconds * 48000L / 1024
  private val playedUs = us(packets * 1024 - 1024)

  /** No edit list: the player plays the priming too. */
  private fun bare(durationUs: Long = us(packets * 1024)) =
    Track("audio/mp4a-latm", 1024, packets * 1024, durationUs = durationUs)

  /** A download: an edit list, which the decoder isn't told of and the player follows. */
  private fun download(durationUs: Long = us(packets * 1024 - 1600), priming: Int = 1600) =
    Track("audio/mp4a-latm", 1024, packets * 1024, lead = priming, first = -priming, durationUs = durationUs)

  /** A plain M4A: the decoder drops the priming. */
  private fun plain(first: Int = -1024, durationUs: Long = playedUs) =
    Track("audio/mp4a-latm", 1024, packets * 1024, delay = 1024, lead = 1024, first = first, durationUs = durationUs)

  @Test fun aFragmentedM4aIsMeasuredFromTheWindowAndStaysInPlayerTime() {
    for (track in listOf(bare(), download())) for (dropped in listOf(0, 704, 1024)) for (fragment in listOf(100L, 470L, 720L)) {
      var skips = 0
      assertOnTheBeat(tail(track, target(track) / fragment * fragment, dropped) { skips++ })
      assertTrue("$skips", skips in 1..fragment)
    }
  }

  @Test fun aFragmentThatStartsAtTheWindowIsPlacedLikeTheOthers() {
    // The seek is less than 1.5 s early, so nothing is skipped. It used to read 24 ms early.
    val never = { fail("it skipped") }
    for (track in listOf(bare(), download())) for (early in listOf(0L, 20L, 60L)) {
      assertOnTheBeat(tail(track, target(track) - early, 1024, onSkip = never))
    }
  }

  @Test fun aSeekThatLeavesThePrimingOutTwiceIsPutBack() {
    for (priming in listOf(1600, 3280)) for (told in listOf(0, priming)) for (landing in listOf(1800L, 2040L, 2084L)) {
      val played = packets * 1024 - priming
      fun track(first: Int) = Track("audio/mp4a-latm", 1024, packets * 1024, delay = told, lead = priming,
        first = first, durationUs = us(played - 300))
      // Once is right, and stays as it is.
      assertOnTheBeat(tail(track(-priming), landing, 1024))
      assertOnTheBeat(tail(track(-priming), landing, 1024, seekOff = -priming))
    }
  }

  /**
   * How far off, in ms, a tail is placed after Android's own seek in a fragmented file: it cuts
   * each index entry to whole microseconds, adds them up, and takes the priming out of the sum,
   * which has it out already when the index [leavesOut] it. Null when the edge is refused.
   */
  private fun androidError(rate: Int, timescale: Int, priming: Int, fragments: Int, leavesOut: Boolean = true,
    durationCountsPriming: Boolean = false, per: Long = 430, packets: Long = fragments * per - 100): Double? {
    fun ticks(samples: Long) = Math.round(samples * timescale / rate.toDouble())
    fun us(ticks: Long) = ticks * 1_000_000 / timescale
    val out = ticks(priming.toLong())
    val durationUs = us(ticks(packets * 1024 - 100 - if (durationCountsPriming) 0 else priming))
    var total = 0L
    var fragment = 0
    while (true) {
      val entry = ticks((fragment + 1) * per * 1024) - ticks(fragment * per * 1024) - if (leavesOut && fragment == 0) out else 0
      if (total + us(entry) > durationUs - 30_500_000 + us(out)) break
      total += us(entry)
      fragment++
    }
    // Where the seek before it lands: the fragment that holds its time.
    fun landing(us: Long): Long {
      var sum = 0L
      for (k in 0L until fragments) {
        val entry = us(ticks(minOf((k + 1) * per, packets) * 1024) - ticks(k * per * 1024) - if (leavesOut && k == 0L) out else 0)
        if (sum + entry > us + us(out)) break
        sum += entry
      }
      return sum - us(out)
    }
    var packet = fragment * per
    val from = total * timescale / 1_000_000 - ticks(packet * 1024) - out
    fun time(at: Long) = if (at < packets) us(ticks(at * 1024) + from) else TrackClock.END
    val clock = TrackClock("audio/mp4a-latm", rate, durationUs, 0, 0, us(-out))
    clock.probeUs?.let { clock.probed(landing(it)) }
    val start = clock.tailStart(time(packet)) { time(++packet) }
    for (k in packet until packets) clock.fed(time(k))
    return clock.tailOriginMs(start, (packets - packet) * 1024, rate)?.minus((packet * 1024 - priming) * 1000.0 / rate)
  }

  @Test fun aLongSongsDriftingIndexStillTellsThePriming() {
    // A minute to two hours, in samples or whole milliseconds, with the priming in the index or not.
    for (rate in listOf(44100, 48000)) for (timescale in listOf(rate, 1000)) for (priming in listOf(1600, 3280)) {
      for (fragments in listOf(7, 110, 360, 720)) for (leavesOut in listOf(true, false)) {
        val case = "$rate $timescale $priming $fragments $leavesOut"
        val off = androidError(rate, timescale, priming, fragments, leavesOut)
        assertNotNull(case, off)
        assertEquals(case, 0.0, off!!, if (timescale == 1000) 2.0 else 1.0)
      }
    }
  }

  @Test fun primingNearWholePacketsIsRefusedPastTheFirstFragment() {
    // The grid can't show it, and neither can the length: Android may take the duration from the index,
    // so both may count the priming, and the times then look as short as when neither does.
    for (rate in listOf(44100, 48000)) for (timescale in listOf(rate, 1000)) for (priming in listOf(1024, 2112)) {
      for (fragments in listOf(7, 20, 110)) for (leavesOut in listOf(true, false)) for (counts in listOf(true, false)) {
        assertNull("$rate $timescale $priming $fragments $leavesOut $counts",
          androidError(rate, timescale, priming, fragments, leavesOut, counts))
      }
    }
  }

  @Test fun aFragmentRightAtTheWindowIsRefusedInASongBarelyLongerThanIt() {
    // 32.5 s: the window opens 2 s in, where the second fragment starts.
    for (counts in listOf(false, true)) {
      assertNull(androidError(48000, 48000, 1024, 17, durationCountsPriming = counts, per = 94, packets = 1524))
    }
    val seconds = us(1524 * 1024L - 1024)
    val plain = Track("audio/mp4a-latm", 1024, 1524 * 1024L, delay = 1024, lead = 1024, first = -1024, durationUs = seconds)
    val edge = tail(plain, target(plain))!!
    assertEquals("$edge", 0.0, (edge.beatMs!! - 250).let { it - Math.round(it / gap) * gap }, 4.0)
  }

  @Test fun aFragmentRightAtTheWindowIsToldFromAPlainFileByAnotherSeek() {
    val landing = target(download(priming = 1024))
    for (seekOff in listOf(0, -1024)) {
      assertNull(tail(download(playedUs, 1024), landing, seekOff = seekOff, probedEarlyUs = 7_000_000))
    }
    // A plain M4A lands within a packet of wherever it's asked to.
    for (early in listOf(0L, 21_000L)) assertOnTheBeat(tail(plain(), target(plain()), probedEarlyUs = early))
    // Only priming that hides asks for that seek.
    for (track in listOf(download(), bare(), plain(first = 0))) {
      assertNull(TrackClock(track.mime, rate, track.durationUs, track.delay, 0, us(track.first.toLong())).probeUs)
    }
  }

  @Test fun aSeekTooFarOffTheGridIsRefused() {
    // Over four hours the index has drifted too far to trust.
    assertNull(androidError(44100, 44100, 1600, 1600))
  }

  @Test fun aSeekToTheFirstFragmentLacksNothing() {
    for (priming in listOf(1024, 1600)) for (counts in listOf(false, true)) {
      assertEquals(0.0, androidError(44100, 44100, priming, 4, durationCountsPriming = counts)!!, 1.0)
    }
  }

  @Test fun anM4aIsPlacedTheSameWhetherItsDurationCountsThePriming() {
    val whole = us(packets * 1024)
    for (dropped in listOf(0, 1024)) for (durationUs in listOf(playedUs, whole, whole - 900, playedUs + 900)) {
      for (track in listOf(plain(durationUs = durationUs), plain(first = 0, durationUs = durationUs),
        bare(durationUs))) {
        assertOnTheBeat(tail(track, 2100, dropped))
      }
    }
  }

  @Test fun anM4asKnownPaddingIsLeftOut() {
    val track = Track("audio/mp4a-latm", 1024, packets * 1024, delay = 2112, padding = 700, lead = 2112, first = -2112,
      durationUs = us(packets * 1024 - 2812))
    assertOnTheBeat(tail(track, target(track), 1024))
  }

  @Test fun aShortDownloadIsReadFromItsPriming() {
    // Its only fragment starts on the priming, before zero (-21,333 us).
    val samples = 37 * 48000L / 1024 * 1024
    val track = Track("audio/mp4a-latm", 1024, samples, lead = 1024, first = -1024, durationUs = us(samples - 1024))
    val edge = tail(track, 0)!!
    val off = (edge.beatMs!! - 250) / gap
    assertEquals("$edge", 0.0, abs(off - Math.round(off)) * gap, 4.0)
    // So near the start that the window opens before zero, where "no more samples" must still fail.
    val clock = TrackClock("audio/mp4a-latm", rate, 30_600_000, 0, 0, -21_333)
    assertEquals(-21_333, clock.tailStart(-21_333) { TrackClock.END })
    assertTrue(runCatching { clock.tailStart(TrackClock.END) { TrackClock.END } }.isFailure)
  }

  @Test fun aStartAndAWholeFileAreReadInPlayerTime() {
    for ((track, trimmed) in listOf(bare() to 0L, download() to 0L, plain() to 1024L, plain(first = 0) to 1024L)) {
      val clock = TrackClock(track.mime, rate, track.durationUs, track.delay, track.padding, us(track.first.toLong()))
      val meter = BeatMeter(rate, 1)
      play(track, trimmed, meter)
      assertOnTheBeat(meter.edge(true, clock.startMs))
      assertEquals(250.0, WholeEdges(true, false).run {
        correction = clock.startMs
        val pcm = ByteBuffer.allocate(rate * 31 * 2).order(ByteOrder.LITTLE_ENDIAN)
        for (i in 0 until rate * 31L) {
          val player = i + trimmed - track.lead
          pcm.putShort((if (player >= rate / 4 && (player - rate / 4) % (rate / 2) < 960) 22000 else 0).toShort())
        }
        pcm.flip()
        add(pcm, PcmEncoding.PCM_16BIT, rate, 1)
        head()!!.beatMs!!
      }, 4.0)
    }
  }

  @Test fun twoKilosamplePacketsNeedNoRuleOfTheirOwn() {
    // HE-AAC: the decoder gives twice the rate the container may name.
    val clock = TrackClock("audio/mp4a-latm", 24000, 60_000_000, 0, 0, 0)
    for (k in 700L until 1400) clock.fed(k * 1024 * 1_000_000 / 24000)
    val origin = clock.tailOriginMs(700L * 1024 * 1_000_000 / 24000, 699L * 2048, 48000)!!
    assertEquals(701 * 1024 / 24.0, origin, .1)
  }

  @Test fun plainFilesAreReadFromWhereTheSeekLandsAsBefore() {
    val never = { fail("it skipped") }
    val samples = seconds * 48000L
    val flac = Track("audio/flac", 4096, samples, durationUs = us(samples))
    assertOnTheBeat(tail(flac, target(flac), onSkip = never))
    val vorbis = Track("audio/vorbis", 1024, samples, durationUs = us(samples))
    // A page starts up to a second early, and the decoder needs a packet to begin.
    for (early in listOf(0L, 20L, 45L)) assertOnTheBeat(tail(vorbis, target(vorbis) - early, 1024, onSkip = never))
    val m4a = plain()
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

  private fun clock(durationUs: Long) = TrackClock("audio/mp4a-latm", rate, durationUs, 0, 0, 0)

  @Test fun aSeekThatMissesByTooMuchFailsInsteadOfReadingTheSong() {
    val duration = 240_000_000L
    val target = duration - 30_500_000
    fun lands(at: Long): Result<Long> {
      var reads = 0
      return runCatching { clock(duration).tailStart(at) { reads++; TrackClock.END } }.also {
        if (at < target - 30_000_000 || at > duration) assertEquals(0, reads)
      }
    }
    // No index, so the seek goes back to the start.
    assertTrue(lands(0).isFailure)
    assertTrue(lands(TrackClock.END).isFailure)
    assertTrue(lands(target - 30_000_001).isFailure)
    assertTrue(lands(duration + 1).isFailure)
    // The samples ran out before the window.
    assertTrue(lands(target - 10_000_000).isFailure)
    assertEquals(target - 1_500_000, lands(target - 1_500_000).getOrThrow())
    assertEquals(target + 400_000, lands(target + 400_000).getOrThrow())
  }

  @Test(expected = FilePcm.Stop::class) fun aCancelledSkipStops() {
    clock(240_000_000).tailStart(200_000_000) { throw FilePcm.Stop() }
  }

  /** What a phone's extractor and decoder gave for 44.1 kHz files (Android 16). */
  @Test fun aPhonesOwnNumbersGiveTheKnownBeat() {
    fun origin(delay: Int, durationUs: Long, startUs: Long, lastUs: Long, endsUs: Long, firstUs: Long = -23_219): Double? {
      val clock = TrackClock("audio/mp4a-latm", 44100, durationUs, delay, 0, firstUs)
      assertEquals(startUs, clock.tailStart(startUs) { fail("it skipped"); 0 })
      clock.fed(lastUs - 23_220)
      clock.fed(lastUs)
      return clock.tailOriginMs(startUs, (endsUs - startUs) * 441 / 10_000, 44100)
    }
    // Every packet decoded from the landing on. In a plain file the origin is the landing's own
    // time. In a fragmented one the phone took the priming out twice, so the sound is later.
    // With a packet of priming that can't be told, so there's no edge.
    assertNull(origin(0, 181_000_000, 150_070_544, 180_976_689, 180_999_909))
    assertEquals(9_935.215 + 36.281, origin(1600, 41_000_000, 9_935_215, 40_957_097, 40_980_317, -36_281)!!, .1)
    assertEquals(153_483.900, origin(1024, 184_000_000, 153_483_900, 183_979_682, 184_002_902)!!, .1)
  }
}
