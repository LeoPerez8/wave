package expo.modules.wavenative.recognize

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** [ShazamHttp] over [HttpURLConnection]. */
class UrlConnectionShazamHttp(
  private val connectTimeoutMs: Int = 4_000,
  private val readTimeoutMs: Int = 8_000,
  private val open: (URL) -> HttpURLConnection = { it.openConnection() as HttpURLConnection },
) : ShazamHttp {
  override fun post(request: ShazamRequest, cancellation: ShazamCancellation): ShazamResponse {
    fun checkActive() {
      if (cancellation.isCancelled) throw IOException("Recognition request cancelled")
    }
    checkActive()
    val connection = open(URL(request.url))
    var completed = false
    cancellation.attach { connection.disconnect() }
    try {
      checkActive()
      connection.instanceFollowRedirects = false
      connection.requestMethod = "POST"
      connection.connectTimeout = connectTimeoutMs
      connection.readTimeout = readTimeoutMs
      connection.doOutput = true
      request.headers.forEach(connection::setRequestProperty)
      val bodyBytes = request.body.toByteArray()
      checkActive()
      connection.outputStream.use {
        checkActive()
        it.write(bodyBytes)
      }
      checkActive()
      val status = connection.responseCode
      if (status !in 200..299) return ShazamResponse(status, "")
      val body = connection.inputStream.use { it.readBytes().toString(Charsets.UTF_8) }
      completed = true
      return ShazamResponse(status, body)
    } catch (e: RuntimeException) {
      // HttpURLConnection reports some broken connections as runtime exceptions.
      throw IOException(e)
    } finally {
      cancellation.detach()
      // Fully consumed streams can return their socket to the platform pool.
      if (!completed) runCatching { connection.disconnect() }
    }
  }
}
