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
      for (i in 0 until 80) pcm.putShort((time * 8 + i) * 2, 22000)
      time += gap
    }
    for (i in 72000 until 80000) pcm.putShort(i * 2, ((80000-i) / 20).toShort())
    return pcm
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
      assertEquals(1260.0 + 11 * gap, tail.trimMs!!, 2.0)
      assertEquals(gap.toDouble(), tail.periodMs!!, 2.0)
      assertTrue(tail.confidence >= 0.8)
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
