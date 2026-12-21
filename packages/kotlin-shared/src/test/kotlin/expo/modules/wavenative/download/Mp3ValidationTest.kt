package expo.modules.wavenative.download

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class Mp3ValidationTest {
  @Test fun `a mislabeled low bitrate file cannot become MP3 320`() {
    val low = File(javaClass.getResource("/fixtures/untagged.mp3")!!.toURI())
    assertThrows(IllegalArgumentException::class.java) { Mp3Validation.validate(low, low.length(), 1500) }
  }

  @Test fun `a truncated last frame fails even when its reported length matches`() {
    val source = File(javaClass.getResource("/fixtures/soulseek-320.mp3")!!.toURI()).readBytes()
    val received = kotlin.io.path.createTempFile().toFile()
    try {
      received.writeBytes(source.copyOf(source.size - 10))
      assertThrows(IllegalArgumentException::class.java) { Mp3Validation.validate(received, received.length(), 1500) }
    } finally { received.delete() }
  }

  @Test fun `a complete 320 file with the wrong recording duration fails`() {
    val file = File(javaClass.getResource("/fixtures/soulseek-320.mp3")!!.toURI())
    assertThrows(IllegalArgumentException::class.java) { Mp3Validation.validate(file, file.length(), 120000) }
  }

  @Test fun `a received original 320 kbps MP3 keeps its audio frames and measured duration`() {
    val file = File(javaClass.getResource("/fixtures/soulseek-320.mp3")!!.toURI())
    val audio = Mp3Validation.validate(file, file.length(), 1500)
    assertEquals("audio/mpeg", audio.mimeType)
    assertEquals(320_000, audio.bitrate)
    assertEquals(1541L, audio.durationMs)
  }
}
