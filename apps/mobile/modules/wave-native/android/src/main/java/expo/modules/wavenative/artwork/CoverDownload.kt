package expo.modules.wavenative.artwork

import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL

/**
 * A cover image from the network, for embedding in a song's file: a download's tags and Fix
 * Song's cover. Throws when the address doesn't answer 200 within its timeouts, or the image is
 * empty or larger than [ArtworkStore.MAX_IMAGE_BYTES].
 */
object CoverDownload {
  fun fetch(url: String, timeoutMs: Int = 2_000): ByteArray {
    val connection = (URL(url).openConnection() as HttpURLConnection).apply {
      connectTimeout = timeoutMs
      readTimeout = timeoutMs
    }
    try {
      check(connection.responseCode == 200)
      return connection.inputStream.use { input ->
        val output = ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        while (output.size() <= ArtworkStore.MAX_IMAGE_BYTES) {
          val count = input.read(buffer)
          if (count < 0) break
          output.write(buffer, 0, count)
        }
        output.toByteArray().also { check(it.isNotEmpty() && it.size <= ArtworkStore.MAX_IMAGE_BYTES) }
      }
    } finally {
      connection.disconnect()
    }
  }
}
