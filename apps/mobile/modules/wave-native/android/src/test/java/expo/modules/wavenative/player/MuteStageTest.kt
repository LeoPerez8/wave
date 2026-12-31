package expo.modules.wavenative.player

import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

class MuteStageTest {
  @Test
  fun silencingOutputKeepsConsumingSamplesAndUnmutingReturnsThem() {
    var muted = true
    val stage = MuteStage { muted }
    stage.configure(AudioProcessor.AudioFormat(44_100, 2, C.ENCODING_PCM_16BIT))

    val silent = play(stage)
    assertArrayEquals(shortArrayOf(0, 0, 0, 0), silent)

    muted = false
    val audible = play(stage)
    assertArrayEquals(shortArrayOf(10_000, 10_000, 10_000, 10_000), audible)
  }

  @Test
  fun anEmptyBufferPassesMutedOrNot() {
    for (muted in listOf(true, false)) {
      val stage = MuteStage { muted }
      stage.configure(AudioProcessor.AudioFormat(44_100, 2, C.ENCODING_PCM_16BIT))
      stage.queueInput(AudioProcessor.EMPTY_BUFFER)
      assertEquals(0, stage.output.remaining())
    }
  }

  private fun play(stage: MuteStage): ShortArray {
    val input = ByteBuffer.allocateDirect(8).order(ByteOrder.nativeOrder())
    repeat(4) { input.putShort(10_000) }
    input.flip()
    stage.queueInput(input)
    assertEquals(input.limit(), input.position())
    val output = stage.output
    return ShortArray(output.remaining() / 2) { output.short }
  }
}
