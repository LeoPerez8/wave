package expo.modules.wavenative.log

import java.io.ByteArrayOutputStream
import java.util.zip.GZIPOutputStream

/**
 * An app log upload's body (docs/spec.md, "App log"): the text Core's `nextLogUpload` chose,
 * gzip-compressed as UTF-8. The sync service stores it as it comes; `scripts/fetch-logs.sh`
 * inflates it on the owner's machine.
 */
object AppLogUpload {
  fun gzip(text: String): ByteArray {
    val bytes = ByteArrayOutputStream(text.length / 4 + 64)
    GZIPOutputStream(bytes).use { it.write(text.toByteArray(Charsets.UTF_8)) }
    return bytes.toByteArray()
  }
}
