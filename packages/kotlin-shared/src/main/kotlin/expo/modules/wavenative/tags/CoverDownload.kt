package expo.modules.wavenative.tags

import expo.modules.wavenative.net.closeUnread
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ExecutionException
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/**
 * A cover image from the network, for embedding in a song's file: a download's tags and Fix
 * Song's cover, on the phone and the desktop. Throws when the address doesn't answer 200, the
 * whole fetch takes longer than the timeout, or the image is empty or larger than the limit.
 */
object CoverDownload {
  /** The largest cover taken, as the phone's artwork store takes. */
  const val MAX_BYTES = 20 * 1024 * 1024

  private const val MAX_REDIRECTS = 3

  fun fetch(
    url: String,
    timeoutMs: Int = 2_000,
    connect: (URL) -> HttpURLConnection = { it.openConnection() as HttpURLConnection },
  ): ByteArray {
    val deadline = System.nanoTime() + timeoutMs * 1_000_000L
    val connection = connect(URL(url)).limited(timeoutMs)
    try {
      return read(connection, deadline, timeoutMs, MAX_BYTES)
    } finally {
      connection.disconnect()
    }
  }

  /**
   * Like [fetch], but every address asked must pass [allowed], each redirect's included, and it
   * never takes longer than [timeoutMs]. A socket's own timeouts can't promise that: they start
   * again for the name, each address tried and each read. So the caller stops waiting, and what
   * is left of the connection ends by those timeouts.
   */
  fun fetchAllowed(url: String, timeoutMs: Int, maxBytes: Int, allowed: (String) -> Boolean): ByteArray {
    val download = FutureTask<ByteArray> { follow(url, timeoutMs, maxBytes, allowed) }
    thread(name = "Wave-cover", isDaemon = true) { download.run() }
    try {
      return download.get(timeoutMs.toLong(), TimeUnit.MILLISECONDS)
    } catch (failure: ExecutionException) {
      throw failure.cause ?: failure
    }
  }

  private fun follow(url: String, timeoutMs: Int, maxBytes: Int, allowed: (String) -> Boolean): ByteArray {
    val deadline = System.nanoTime() + timeoutMs * 1_000_000L
    var address = url
    repeat(MAX_REDIRECTS + 1) {
      check(allowed(address)) { "The cover's address isn't allowed" }
      val left = ((deadline - System.nanoTime()) / 1_000_000L).toInt()
      check(left > 0) { "The cover took longer than $timeoutMs ms" }
      val connection = (URL(address).openConnection() as HttpURLConnection).limited(left).apply { instanceFollowRedirects = false }
      try {
        if (connection.responseCode !in REDIRECTS) return read(connection, deadline, timeoutMs, maxBytes)
        address = URL(URL(address), checkNotNull(connection.getHeaderField("Location"))).toString()
        connection.closeUnread()
      } finally {
        connection.disconnect()
      }
    }
    error("The cover redirects too many times")
  }

  private fun HttpURLConnection.limited(timeoutMs: Int) = apply {
    connectTimeout = timeoutMs
    readTimeout = timeoutMs
  }

  private val REDIRECTS = setOf(301, 302, 303, 307, 308)

  private fun read(connection: HttpURLConnection, deadline: Long, timeoutMs: Int, maxBytes: Int): ByteArray {
    val status = connection.responseCode
    if (status != 200) {
      connection.closeUnread()
      error("The cover's address answered http $status")
    }
    return connection.inputStream.use { input ->
      val output = ByteArrayOutputStream()
      val buffer = ByteArray(8192)
      while (output.size() <= maxBytes) {
        // A server trickling bytes doesn't hold the write up past the deadline.
        check(System.nanoTime() < deadline) { "The cover took longer than $timeoutMs ms" }
        val count = input.read(buffer)
        if (count < 0) break
        output.write(buffer, 0, count)
      }
      output.toByteArray().also { check(it.isNotEmpty() && it.size <= maxBytes) }
    }
  }

  /** [image]'s MIME type by its first bytes: JPEG, PNG, WebP or GIF; null for anything else. */
  fun mimeTypeOf(image: ByteArray): String? {
    fun at(i: Int) = image.getOrNull(i)?.toInt()?.and(0xFF)
    return when {
      at(0) == 0xFF && at(1) == 0xD8 && at(2) == 0xFF -> "image/jpeg"
      at(0) == 0x89 && at(1) == 'P'.code && at(2) == 'N'.code && at(3) == 'G'.code -> "image/png"
      at(0) == 'G'.code && at(1) == 'I'.code && at(2) == 'F'.code -> "image/gif"
      at(0) == 'R'.code && at(1) == 'I'.code && at(2) == 'F'.code && at(3) == 'F'.code &&
        at(8) == 'W'.code && at(9) == 'E'.code && at(10) == 'B'.code && at(11) == 'P'.code -> "image/webp"
      else -> null
    }
  }
}
