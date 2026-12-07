package expo.modules.wavenative.log

import java.util.zip.GZIPInputStream
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AppLogUploadTest {
  @Test fun `the body inflates back to the exact text, as UTF-8`() {
    val text = "Wave 0.9.0-ti (build 1)\n\n2026-12-06T09:30:00.000Z I app: Beyoncé · started\n"
    val body = AppLogUpload.gzip(text)
    assertEquals(0x1f, body[0].toInt() and 0xff)
    assertEquals(0x8b, body[1].toInt() and 0xff)
    assertEquals(text, GZIPInputStream(body.inputStream()).readBytes().toString(Charsets.UTF_8))
  }

  @Test fun `a log's repeated lines compress well under the text`() {
    val text = (0 until 5_000).joinToString("") { "2026-12-06T09:30:00.000Z I WaveTiming: step=$it\n" }
    assertTrue(AppLogUpload.gzip(text).size < text.length / 4)
  }
}
