package expo.modules.wavenative.recognize

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** [ShazamHttp] over [HttpURLConnection]. */
class UrlConnectionShazamHttp(private val connectTimeoutMs: Int = 4_000, private val readTimeoutMs: Int = 8_000) : ShazamHttp {
  override fun post(request: ShazamRequest): ShazamResponse = post(request, ShazamCancellation())

  override fun post(request: ShazamRequest, cancellation: ShazamCancellation): ShazamResponse {
    val connection = URL(request.url).openConnection() as HttpURLConnection
    var completed = false
    cancellation.attach { connection.disconnect() }
    try {
      if (cancellation.isCancelled) throw IOException("Recognition request cancelled")
      connection.requestMethod = "POST"
      connection.connectTimeout = connectTimeoutMs
      connection.readTimeout = readTimeoutMs
      connection.doOutput = true
      request.headers.forEach(connection::setRequestProperty)
      connection.outputStream.use { it.write(request.body.toByteArray()) }
      val status = connection.responseCode
      val stream = if (status in 200..299) connection.inputStream else connection.errorStream
      val body = stream?.use { it.readBytes().toString(Charsets.UTF_8) }.orEmpty()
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
