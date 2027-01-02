package expo.modules.wavenative.normalize

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyBoolean
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.ArgumentMatchers.anyLong
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito.doAnswer
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.mockStatic
import org.mockito.Mockito.`when`
import org.mockito.Mockito.withSettings

/**
 * A download read from the file to the edge, through the real [FileBeat], [FileLoudness] and
 * [FilePcm]: only Android's extractor and decoder are stand-ins. YouTube's files leave 1,600
 * samples out by their edit list, which the extractor follows. The decoder is told of them, as on the
 * Redmi, or not, as with an edit list whose length the header doesn't match. After a
 * seek past the first fragment the extractor leaves them out twice, as the Redmi's does.
 */
class DecodedDownloadTest {
  @get:Rule val folder = TemporaryFolder()

  private val rate = 48000
  private val priming = 1600
  private val seconds = 75
  private val packets = (seconds * rate + priming + 1023) / 1024
  private val fragment = 430

  /** The packet the extractor is on. */
  private var packet = 0
  private var leftOut = priming

  /** What the decoder throws in place of its third output. */
  private var fault: Exception? = null

  /** Whether the decoder is told of the priming, and drops it. */
  private var told = false

  private fun format(): MediaFormat = mock(MediaFormat::class.java, withSettings().stubOnly()).also { format ->
    `when`(format.getString(MediaFormat.KEY_MIME)).thenReturn("audio/mp4a-latm")
    `when`(format.getInteger(MediaFormat.KEY_SAMPLE_RATE)).thenReturn(rate)
    `when`(format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)).thenReturn(1)
    `when`(format.getInteger(anyString(), anyInt())).thenAnswer {
      if (told && it.getArgument<String>(0) == MediaFormat.KEY_ENCODER_DELAY) priming else it.getArgument<Int>(1)
    }
    `when`(format.containsKey(MediaFormat.KEY_DURATION)).thenReturn(true)
    `when`(format.getLong(MediaFormat.KEY_DURATION)).thenReturn(seconds * 1_000_000L)
    `when`(format.getLong(anyString(), anyLong())).thenReturn(seconds * 1_000_000L)
  }

  private fun prepare(extractor: MediaExtractor) {
    val format = format()
    packet = 0
    leftOut = priming
    `when`(extractor.trackCount).thenReturn(1)
    `when`(extractor.getTrackFormat(0)).thenReturn(format)
    `when`(extractor.sampleTime).thenAnswer {
      if (packet < packets) Math.floorDiv((packet * 1024L - leftOut) * 1_000_000, rate.toLong()) else -1L
    }
    `when`(extractor.readSampleData(any(ByteBuffer::class.java), anyInt())).thenAnswer { if (packet < packets) 100 else -1 }
    `when`(extractor.advance()).thenAnswer { ++packet < packets }
    doAnswer {
      // Only a fragment's start can be reached.
      packet = (it.getArgument<Long>(0) * rate / 1_000_000 / 1024).toInt() / fragment * fragment
      leftOut = if (packet > 0) 2 * priming else priming
      null
    }.`when`(extractor).seekTo(anyLong(), anyInt())
  }

  /** Hands back each packet whole, the priming too unless it was [told] of it: a click every 500 ms of player time, 250 ms in. */
  private fun decoder(): MediaCodec {
    val format = format()
    val codec = mock(MediaCodec::class.java, withSettings().stubOnly())
    val waiting = ArrayDeque<Pair<Int, Int>>()
    var drop = if (told) priming else 0
    `when`(codec.outputFormat).thenReturn(format)
    `when`(codec.dequeueInputBuffer(anyLong())).thenReturn(0)
    `when`(codec.getInputBuffer(anyInt())).thenReturn(ByteBuffer.allocate(1024))
    doAnswer {
      waiting.addLast(packet to it.getArgument<Int>(4))
      null
    }.`when`(codec).queueInputBuffer(anyInt(), anyInt(), anyInt(), anyLong(), anyInt())
    var outputs = 0
    `when`(codec.dequeueOutputBuffer(any(MediaCodec.BufferInfo::class.java), anyLong())).thenAnswer {
      if (++outputs == 3) fault?.let { throw it }
      val next = waiting.firstOrNull() ?: return@thenAnswer MediaCodec.INFO_TRY_AGAIN_LATER
      val info = it.getArgument<MediaCodec.BufferInfo>(0)
      val dropped = minOf(drop, 1024)
      drop -= dropped
      info.offset = 2 * dropped
      info.flags = next.second
      info.size = if (next.second == MediaCodec.BUFFER_FLAG_END_OF_STREAM) 0 else 2048 - info.offset
      0
    }
    `when`(codec.getOutputBuffer(anyInt())).thenAnswer {
      val from = waiting.first().first * 1024L - priming
      val pcm = ByteBuffer.allocate(2048).order(ByteOrder.LITTLE_ENDIAN)
      for (i in 0 until 1024) {
        val at = from + i
        pcm.putShort((if (at >= 0 && (at - rate / 4).mod(rate / 2L) < 960) 22000 else 0).toShort())
      }
      pcm.flip()
      pcm
    }
    doAnswer {
      waiting.removeFirst()
      null
    }.`when`(codec).releaseOutputBuffer(anyInt(), anyBoolean())
    return codec
  }

  private fun <T> onThePhone(run: () -> T): T {
    val codec = decoder()
    return mockStatic(MediaCodec::class.java).use { codecs ->
      codecs.`when`<MediaCodec> { MediaCodec.createDecoderByType(anyString()) }.thenReturn(codec)
      mockConstruction(MediaExtractor::class.java, withSettings().stubOnly()) { extractor, _ -> prepare(extractor) }.use { run() }
    }
  }

  private val path get() = folder.newFile().path

  private fun toldOrNot(check: () -> Unit) = listOf(false, true).forEach {
    told = it
    check()
  }

  @Test fun anEndIsPlacedByThePacketsTheDecoderWasGiven() = toldOrNot {
    val edge = onThePhone { FileBeat.measure(path, true) { false } }
    assertEquals("$edge", 74_750.0, edge!!.beatMs!!, 4.0)
    assertTrue("$edge", edge.confidence >= .75)
  }

  @Test fun aStartLeavesOutThePriming() = toldOrNot {
    val edge = onThePhone { FileBeat.measure(path, false) { false } }
    assertEquals("$edge", 250.0, edge!!.beatMs!!, 4.0)
  }

  private fun codecError(code: Int) = mock(MediaCodec.CodecException::class.java, withSettings().stubOnly())
    .also { `when`(it.errorCode).thenReturn(code) }

  @Test fun aCodecServiceThatDiesSaysNothingAboutTheFile() {
    val path = path
    // Android reports the death once, then only that the codec is in no state to be used.
    val late = IllegalStateException().apply {
      stackTrace = arrayOf(StackTraceElement("android.media.MediaCodec", "native_dequeueOutputBuffer", "MediaCodec.java", 1))
    }
    for ((thrown, lasting) in listOf(codecError(-32) to false, late to false, codecError(-1010) to true)) {
      fault = thrown
      val failure = onThePhone { runCatching { FileBeat.measure(path, true) { false } } }.exceptionOrNull()
      assertNotNull(failure)
      assertEquals("$failure", lasting, FileBeat.lasting(failure as Exception, File(path)))
      val outcome = onThePhone { FileLoudness.measure(path) { false } }
      assertEquals("$outcome", lasting, outcome is FileLoudness.Outcome.Unmeasurable)
    }
  }

  @Test fun theLoudnessReadGivesBothEndsTheSamePlace() = toldOrNot {
    val edges = WholeEdges(true, true)
    val outcome = onThePhone { FileLoudness.measure(path, { false }, edges) }
    assertTrue("$outcome", outcome is FileLoudness.Outcome.Measured)
    assertEquals(250.0, edges.head()!!.beatMs!!, 4.0)
    assertEquals(74_750.0, edges.tail()!!.beatMs!!, 4.0)
  }
}
