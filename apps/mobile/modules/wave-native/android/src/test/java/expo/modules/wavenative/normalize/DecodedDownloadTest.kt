package expo.modules.wavenative.normalize

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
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
  private var priming = 1600
  private val seconds = 75
  private val packets get() = (seconds * rate + priming + 1023) / 1024
  private var fragment = 430

  /** The packet the extractor is on. */
  private var packet = 0
  private var leftOut = priming

  /** What each decoder, in turn, throws at an output: which (0: before its first packet), and what. The ones after them work. */
  private var faults = listOf<Pair<Int, Exception>>()

  private var decoders = 0

  private var plainFile = false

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
      leftOut = if (packet > 0 && !plainFile) 2 * priming else priming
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
    `when`(codec.getInputBuffer(anyInt())).thenReturn(ByteBuffer.allocate(1024))
    doAnswer {
      waiting.addLast(packet to it.getArgument<Int>(4))
      null
    }.`when`(codec).queueInputBuffer(anyInt(), anyInt(), anyInt(), anyLong(), anyInt())
    var outputs = 0
    val fault = faults.getOrNull(decoders++)
    `when`(codec.dequeueInputBuffer(anyLong())).thenAnswer { if (fault?.first == 0) throw fault.second else 0 }
    `when`(codec.dequeueOutputBuffer(any(MediaCodec.BufferInfo::class.java), anyLong())).thenAnswer {
      if (++outputs == fault?.first) throw fault.second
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
    decoders = 0
    return mockStatic(MediaCodec::class.java).use { codecs ->
      codecs.`when`<MediaCodec> { MediaCodec.createDecoderByType(anyString()) }.thenAnswer { decoder() }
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

  // Android reports a death or a rejected file once at most, then only that the codec is in no state to be used.
  private val plain = IllegalStateException().apply {
    stackTrace = arrayOf(StackTraceElement("android.media.MediaCodec", "native_dequeueOutputBuffer", "MediaCodec.java", 1))
  }

  private fun assertFails(lasting: Boolean, tries: Int) {
    val path = path
    val failure = onThePhone { runCatching { FileBeat.measure(path, true) { false } } }.exceptionOrNull()
    assertNotNull(failure)
    assertEquals("$failure", lasting, FileBeat.lasting(failure as Exception, File(path)))
    assertEquals(tries, decoders)
    val outcome = onThePhone { FileLoudness.measure(path) { false } }
    assertEquals("$outcome", if (lasting) "Unmeasurable" else "Unreadable", outcome.javaClass.simpleName)
    assertEquals(tries, decoders)
  }

  @Test fun aCodecServiceThatSaysItDiedSaysNothingAboutTheFile() {
    faults = listOf(3 to codecError(-32))
    assertFails(lasting = false, tries = 1)
  }

  @Test fun aFileTheDecoderRejectsIsBlamed() {
    faults = listOf(3 to codecError(-1010))
    assertFails(lasting = true, tries = 1)
    // The same rejection while Wave waits for a buffer names no reason. The decoder works on its
    // own thread, so Wave has handed it a few packets more or less by then.
    for (second in listOf(300, 305)) {
      faults = listOf(300 to plain, second to plain)
      assertFails(lasting = true, tries = 2)
    }
  }

  @Test fun aCodecServiceThatKeepsDyingSaysNothingAboutTheFile() {
    for (second in listOf(600 to plain, 300 to codecError(-32))) {
      faults = listOf(300 to plain, second)
      assertFails(lasting = false, tries = 2)
    }
    // Before the first packet the decoder knows nothing of the file.
    faults = listOf(0 to plain, 0 to plain)
    assertFails(lasting = false, tries = 2)
  }

  @Test fun aDecodeThatFailsOnceIsReadAgainFromItsStart() {
    // Past the 30 s the head is read from, so a reading that kept anything of the first try would show.
    faults = listOf(1000 to plain)
    val beat = onThePhone { FileBeat.measure(path, true) { false } }
    assertEquals("$beat", 74_750.0, beat!!.beatMs!!, 4.0)
    faults = listOf(2000 to plain)
    val edges = WholeEdges(true, true)
    val again = onThePhone { FileLoudness.measure(path, { false }, edges) }
    faults = listOf()
    assertEquals(onThePhone { FileLoudness.measure(path) { false } }, again)
    assertEquals(250.0, edges.head()!!.beatMs!!, 4.0)
    assertEquals(74_750.0, edges.tail()!!.beatMs!!, 4.0)
  }

  @Test fun aPacketOfPrimingIsRefusedEvenWhenAFragmentStartsAtTheWindow() {
    priming = 1024
    // The window opens in packet 2085: fragments of 695 put one of their starts right there.
    for (size in listOf(430, 695)) {
      fragment = size
      assertNull(onThePhone { FileBeat.measure(path, true) { false } })
    }
    // A plain file reaches any packet, and has nothing left out twice.
    fragment = 1
    told = true
    plainFile = true
    assertEquals(74_750.0, onThePhone { FileBeat.measure(path, true) { false } }!!.beatMs!!, 4.0)
  }

  @Test fun theLoudnessReadGivesBothEndsTheSamePlace() = toldOrNot {
    val edges = WholeEdges(true, true)
    val outcome = onThePhone { FileLoudness.measure(path, { false }, edges) }
    assertTrue("$outcome", outcome is FileLoudness.Outcome.Measured)
    assertEquals(250.0, edges.head()!!.beatMs!!, 4.0)
    assertEquals(74_750.0, edges.tail()!!.beatMs!!, 4.0)
  }
}
