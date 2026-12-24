package expo.modules.wavenative.tags

import com.sun.net.httpserver.HttpServer
import java.io.ByteArrayInputStream
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.URL
import java.util.Collections
import java.util.concurrent.Executors
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class CoverDownloadTest {
  @Test fun aDownloadChecksEveryAddressItIsSentToAndItsSizeAndTime() {
    val server = HttpServer.create(InetSocketAddress(InetAddress.getByName("127.0.0.1"), 0), 0)
    val asked = Collections.synchronizedList(mutableListOf<String>())
    fun serve(path: String, status: Int, body: ByteArray = ByteArray(0), to: String? = null, delay: Long = 0) =
      server.createContext(path) { call ->
        asked += path
        Thread.sleep(delay)
        to?.let { call.responseHeaders.add("Location", it) }
        call.sendResponseHeaders(status, if (body.isEmpty()) -1 else body.size.toLong())
        call.responseBody.use { out -> out.write(body) }
      }
    serve("/image", 200, ByteArray(100) { 1 })
    serve("/moved", 302, to = "/image")
    serve("/away", 302, to = "/private")
    serve("/private", 200, ByteArray(10))
    serve("/loop", 302, to = "/loop")
    serve("/slow", 200, ByteArray(10), delay = 1500)
    server.createContext("/stalled") { call ->
      Thread.sleep(400)
      call.sendResponseHeaders(200, 10)
      call.responseBody.flush()
      Thread.sleep(3000)
      call.close()
    }
    server.executor = Executors.newCachedThreadPool()
    server.start()
    try {
      val base = "http://127.0.0.1:${server.address.port}"
      fun fetch(path: String, limit: Int = 100) =
        CoverDownload.fetchAllowed(base + path, 500, limit) { it.startsWith(base) && !it.endsWith("/private") }
      assertEquals(100, fetch("/image").size)
      assertEquals(100, fetch("/moved").size)
      assertThrows(IllegalStateException::class.java) { fetch("/image", 99) }
      assertThrows(IllegalStateException::class.java) { fetch("/private") }
      assertThrows(IllegalStateException::class.java) { fetch("/away") }
      assertFalse(asked.contains("/private"))
      assertThrows(IllegalStateException::class.java) { fetch("/loop") }
      assertEquals(4, asked.count { it == "/loop" })
      for (path in listOf("/slow", "/stalled")) {
        val started = System.nanoTime()
        assertThrows(Exception::class.java) { fetch(path) }
        assertTrue("$path is given up at 500 ms", System.nanoTime() - started < 800_000_000L)
      }
    } finally {
      server.stop(0)
    }
  }

  /** Android keeps the connection of an unclosed answer, with its buffers, after `disconnect` (#2753). */
  @Test fun aRefusedCoverLeavesNoOpenAnswer() {
    var closed = false
    val refused = object : HttpURLConnection(URL("https://example.invalid/cover.jpg")) {
      override fun connect() = Unit
      override fun disconnect() = Unit
      override fun usingProxy() = false
      override fun getResponseCode() = 404
      override fun getErrorStream() = object : ByteArrayInputStream(ByteArray(10)) {
        override fun close() {
          closed = true
        }
      }
    }
    assertThrows(IllegalStateException::class.java) { CoverDownload.fetch("https://example.invalid") { refused } }
    assertTrue(closed)
  }
}
