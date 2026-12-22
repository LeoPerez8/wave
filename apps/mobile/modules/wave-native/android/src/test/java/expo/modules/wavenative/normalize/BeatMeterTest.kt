package expo.modules.wavenative.normalize

import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.*
import org.junit.Test

class BeatMeterTest {
  private fun signal(intervals: List<Int>): ByteBuffer {
    val pcm = ByteBuffer.allocate(8000 * 10 * 2).order(ByteOrder.LITTLE_ENDIAN)
    var time = 250
    for (gap in intervals) {
      for (i in 0 until 320) pcm.putShort((time * 8 + i) * 2, 22000)
      time += gap
    }
    for (i in 72000 until 80000) pcm.putShort(i * 2, ((80000-i) / 20).toShort())
    return pcm
  }

  @Test fun oneLongPcmPassKeepsOnlyTheFirstAndLastWindowInPlayerTime() {
    val edges = WholeEdges(true, true)
    edges.correction = -11.0
    val block = ByteBuffer.allocate(8000 * 37 * 2).order(ByteOrder.LITTLE_ENDIAN)
    for (i in 0 until 12) {
      for (sample in 0 until 320) {
        block.putShort(((250 + i * 400) * 8 + sample) * 2, 22000)
        block.putShort(((29000 + i * 500) * 8 + sample) * 2, 22000)
      }
    }
    edges.add(block, PcmEncoding.PCM_16BIT, 8000, 1)
    assertEquals(0, block.position())
    assertEquals(239.0, edges.head()!!.beatMs!!, 2.0)
    assertEquals(400.0, edges.head()!!.periodMs!!, 2.0)
    assertEquals(34489.0, edges.tail()!!.beatMs!!, 2.0)
    assertEquals(500.0, edges.tail()!!.periodMs!!, 2.0)
    val short = WholeEdges(false, true)
    short.add(signal(List(9) { 500 }), PcmEncoding.PCM_16BIT, 8000, 1)
    assertNull(short.head())
    assertEquals(4250.0, short.tail()!!.beatMs!!, 2.0)
  }

  @Test fun trimsQuietEndsAndMeasuresNearEachEdge() {
    for (gap in listOf(400, 500, 625)) {
      val meter = BeatMeter(8000, 1)
      meter.add(signal(List(12) { gap }), PcmEncoding.PCM_16BIT)
      val head = meter.edge(false, 0.0)
      val tail = meter.edge(true, 1000.0)
      assertEquals(250.0, head.trimMs!!, 2.0)
      assertEquals(250.0, head.beatMs!!, 2.0)
      assertEquals(1250.0 + 11 * gap, tail.beatMs!!, 2.0)
      assertEquals(1290.0 + 11 * gap, tail.trimMs!!, 2.0)
      assertEquals(gap.toDouble(), tail.periodMs!!, 2.0)
      assertTrue(tail.confidence >= 0.8)
    }
  }

  @Test fun findsTheBeatUnderOffbeatsAndASyncopatedMelody() {
    val rate = 16000
    for (gap in listOf(430, 500, 610)) {
      val random = java.util.Random(7)
      val mix = DoubleArray(rate * 20)
      fun note(atMs: Double, lengthMs: Int, level: Double, wave: (Double) -> Double) {
        val start = (atMs * rate / 1000).toInt()
        for (i in 0 until minOf(lengthMs * rate / 1000, mix.size - start)) {
          val t = i.toDouble() / rate
          mix[start + i] += level * wave(t) * kotlin.math.exp(-t * 4000 / lengthMs)
        }
      }
      val beats = (18500 - 300) / gap
      for (beat in 0..beats) {
        val at = 300.0 + beat * gap
        note(at, 150, .5) { kotlin.math.sin(2 * Math.PI * 60 * it) }
        if (beat % 2 == 1) note(at, 120, .3) { random.nextGaussian() * .4 }
        for (half in 0..1) note(at + half * gap / 2.0, 40, .1) { random.nextGaussian() * .4 }
        // Notes between the beats: what made gaps between attacks useless on real songs.
        if (random.nextInt(3) > 0) {
          val pitch = 220.0 * (1 + random.nextInt(5) / 4.0)
          note(at + gap * (1 + random.nextInt(3)) / 4.0, 300, .2) { kotlin.math.sin(2 * Math.PI * pitch * it) }
        }
      }
      val pcm = ByteBuffer.allocate(mix.size * 2).order(ByteOrder.LITTLE_ENDIAN)
      for (value in mix) pcm.putShort((value * 25000).toInt().coerceIn(-32768, 32767).toShort())
      pcm.flip()
      val meter = BeatMeter(rate, 1).apply { add(pcm, PcmEncoding.PCM_16BIT) }
      val head = meter.edge(false, 0.0)
      val tail = meter.edge(true, 0.0)
      for (edge in listOf(head, tail)) {
        assertTrue("$gap $edge", edge.confidence >= .75)
        assertEquals(gap.toDouble(), edge.periodMs!!, 1.0)
        val off = (edge.beatMs!! - 300) / gap
        assertEquals("$gap $edge", kotlin.math.round(off) * gap, off * gap, 12.0)
      }
      assertTrue(head.beatMs!! - head.trimMs!! < gap)
      assertTrue(tail.trimMs!! - tail.beatMs!! in 0.0..gap.toDouble())
    }
  }

  @Test fun aSongCutOnTheBeatEndsWithTheBeatBeforeIt() {
    for (extra in listOf(-3, 0, 3)) {
      val pcm = ByteBuffer.allocate((250 + 12 * 500 + extra) * 8 * 2).order(ByteOrder.LITTLE_ENDIAN)
      for (i in 250 * 8 until pcm.capacity() / 2) {
        val into = (i - 250 * 8) % 4000
        pcm.putShort(i * 2, (if (into < 320) 22000 else 2000).toShort())
      }
      val tail = BeatMeter(8000, 1).apply { add(pcm, PcmEncoding.PCM_16BIT) }.edge(true, 0.0)
      assertEquals("$extra", 5750.0, tail.beatMs!!, 4.0)
    }
  }

  @Test fun silenceAndIrregularHitsProvideNoReliableGrid() {
    val meter = BeatMeter(8000, 1)
    meter.add(signal(listOf(500, 690, 301, 823, 472, 622, 750)), PcmEncoding.PCM_16BIT)
    assertTrue(meter.edge(true, 0.0).confidence < 0.6)
    val silent = BeatMeter(8000, 1)
    silent.add(ByteBuffer.allocate(8000), PcmEncoding.PCM_16BIT)
    assertNull(silent.edge(false, 0.0).beatMs)
    assertEquals(0.0, silent.edge(false, 0.0).confidence, 0.0)
  }

  @Test fun anchorsASeekToTheDecodedEndAndRejectsBrokenMetadata() {
    // AAC: priming is already absent from the returned PCM. The extractor's
    // seek time alone is off by a full packet when the codec starts mid-file.
    assertEquals(6500.0, tailOriginMs("audio/mp4a-latm", 48000, 37021.333, 1024, 0, 1464640, 6478.667)!!, .001)
    assertEquals(6500.0, tailOriginMs("audio/vorbis", 48000, 37000.0, 0, 0, 1464000, 6478.667)!!, .001)
    assertEquals(6500.0, tailOriginMs("audio/mpeg", 48000, 37040.0, 576, 1344, 1464000, 6528.0)!!, .001)
    assertEquals(6500.0, tailOriginMs("audio/mpeg", 48000, 39888.0, 0, 0, 1464000, 6500.0)!!, .001)
    assertNull(tailOriginMs("audio/vorbis", 48000, 38200.0, 0, 0, 1464000, 6500.0))
  }

  @Test fun offsetsOnlyGaplessMp3WithTheObservedDecoderConvention() {
    assertEquals(-529.0 / 48, beatCorrectionMs("audio/mpeg", 48000, 576), 0.001)
    assertEquals(0.0, beatCorrectionMs("audio/mpeg", 48000, 0), 0.0)
    assertEquals(0.0, beatCorrectionMs("audio/mp4a-latm", 48000, 1024), 0.0)
  }
}
