package expo.modules.wavenative.party

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.net.Inet4Address
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.zip.GZIPOutputStream
import kotlin.concurrent.thread

internal data class PartyLan(val address: InetAddress, val prefix: Int) {
  init {
    require(address is Inet4Address && !address.isAnyLocalAddress && prefix in 1..32)
  }

  fun contains(peer: InetAddress): Boolean {
    if (peer !is Inet4Address) return false
    val local = address.address
    val remote = peer.address
    return local.indices.all { i ->
      val bits = (prefix - i * 8).coerceIn(0, 8)
      val mask = (255 shl (8 - bits)) and 255
      (local[i].toInt() and mask) == (remote[i].toInt() and mask)
    }
  }
}

internal class PartyGate {
  private val calls = mutableMapOf<InetAddress, ArrayDeque<Long>>()
  private var open = 0

  @Synchronized fun enter(peer: InetAddress, now: Long): Boolean {
    if (open >= 20) return false
    if (calls.size >= 256) {
      calls.entries.removeAll { it.value.last() <= now - 60_000 }
      if (peer !in calls && calls.size >= 256) return false
    }
    val recent = calls.getOrPut(peer) { ArrayDeque() }
    while (recent.isNotEmpty() && recent.first() <= now - 60_000) recent.removeFirst()
    if (recent.size >= 60) return false
    recent.addLast(now)
    open++
    return true
  }

  @Synchronized fun leave() { open-- }
}

/** One request per connection. State readers sleep until playback changes or the poll expires. */
internal class PartyServer(
  lan: PartyLan,
  page: String,
  catalogue: String,
  expiredPage: String,
  private val covers: PartyCovers,
  private val inbox: PartyInbox? = null,
) : Closeable {
  val code: String = Base64.getUrlEncoder().withoutPadding().encodeToString(
    ByteArray(16).also { SecureRandom().nextBytes(it) },
  )
  private val root = "/f/$code"
  private val expired = expiredPage.toByteArray()
  private val html = gzip(page)
  private val songs = gzip(catalogue)
  private val gate = PartyGate()
  private val workers = Executors.newFixedThreadPool(20)
  private val monitor = Object()
  private var state = "{}"
  private var waiting = "[]"
  // Opaque song tokens and one-based places from the full queue. Receipt-only
  // updates omit this potentially large map.
  private var queued = "{}"
  private var byGuest: Map<String, String> = emptyMap()

  /** Partition before replying. No other guest's receipts or browser ids go onto the wire. */
  fun publish(json: String) {
    val snapshot = Json.parseToJsonElement(json).jsonObject
    val yt = snapshot["yt"]?.toString() == "true"
    val open = snapshot.getValue("waiting").toString()
    val places = snapshot["queued"]?.jsonObject?.toString()
    val personal = snapshot.getValue("byGuest").jsonObject.mapValues { it.value.toString() }
    val downloads = snapshot["covers"]?.toString() == "true"
    synchronized(monitor) {
      if (!ended && (waiting != open || byGuest != personal || yt != (inbox?.enabled == true) ||
          downloads != covers.mayDownload ||
          (places != null && places != queued))) {
        if (places != null) queued = places
        inbox?.allowSearch(yt)
        covers.mayDownload = downloads
        waiting = open
        byGuest = personal
        revision++
        monitor.notifyAll()
      }
    }
  }

  private var revision = 0L
  @Volatile private var ended = false
  private val listener = ServerSocket(0, 20, lan.address)
  val port = listener.localPort
  private val host = "${lan.address.hostAddress}:$port"

  init {
    thread(name = "Wave-party", isDaemon = true) {
      while (!listener.isClosed) {
        val socket = try { listener.accept() } catch (_: java.io.IOException) { break }
        if (!lan.contains(socket.inetAddress) ||
          !gate.enter(socket.inetAddress, TimeUnit.NANOSECONDS.toMillis(System.nanoTime()))) {
          socket.close()
          continue
        }
        try {
          workers.execute {
            try {
              socket.use { serve(it) }
            } catch (_: java.io.IOException) {
              // The browser went away.
            } catch (_: InterruptedException) {
              Thread.currentThread().interrupt()
            } finally {
              gate.leave()
            }
          }
        } catch (_: java.util.concurrent.RejectedExecutionException) {
          socket.close()
          gate.leave()
        }
      }
    }
  }

  fun update(json: String) = synchronized(monitor) {
    if (state != json && !ended) {
      state = json
      revision++
      monitor.notifyAll()
    }
  }

  fun end() = synchronized(monitor) {
    ended = true
    monitor.notifyAll()
  }

  override fun close() {
    end()
    listener.close()
    workers.shutdownNow()
  }

  private fun poll(guest: String?, since: Long?): String = synchronized(monitor) {
    if (!ended && revision == since) monitor.wait(25_000L)
    val receipts = byGuest[guest] ?: "{}"
    if (ended) """{"ended":true,"requests":$receipts}"""
    else """{"revision":$revision,"state":$state,"yt":${inbox?.enabled == true},"covers":${covers.mayDownload},"waiting":$waiting,"queued":$queued,"requests":$receipts}"""
  }

  private data class Route(val target: String, val post: PartyReply? = null, val guest: String? = null)
  private fun route(socket: Socket): Route? {
    val input = socket.getInputStream().buffered()
    val request = StringBuilder()
    val deadline = System.nanoTime() + 5_000_000_000L
    socket.soTimeout = 5000
    while (!request.endsWith("\r\n\r\n")) {
      val byte = input.read()
      if (byte < 0 || request.length >= 8192 || System.nanoTime() > deadline) return null
      request.append(byte.toChar())
    }
    val lines = request.toString().dropLast(4).split("\r\n")
    val parts = lines.first().split(' ')
    if (parts.size != 3 || parts.first() !in listOf("GET", "POST") || parts.last() != "HTTP/1.1") return null
    var guest: String? = null
    var matched = false
    var length: Int? = null
    for (header in lines.drop(1)) {
      val name = header.substringBefore(':')
      if (name.isBlank() || name != name.trim() || ':' !in header) return null
      val value = header.substringAfter(':').trim()
      when (name.lowercase()) {
        "host" -> if (matched || value != host) return null else matched = true
        "x-wave-guest" -> if (guest != null) return null else guest = value
        "transfer-encoding" -> return null
        "content-length" -> {
          if (length != null) return null
          length = value.toIntOrNull() ?: return null
        }
      }
    }
    if (!matched) return null
    val target = parts[1]
    if (parts.first() == "GET") return Route(target, guest = guest).takeIf { (length ?: 0) == 0 }
    val search = target == "$root/search"
    if (ended || (!search && target != "$root/request") || inbox == null) return null
    val size = length ?: 0
    if (size !in 1..1024) return Route(target, PartyReply("400 Bad Request"))
    val body = ByteArray(size)
    var offset = 0
    while (offset < size) {
      val read = input.read(body, offset, size - offset)
      if (read < 0 || System.nanoTime() > deadline) return null
      offset += read
    }
    return Route(target, inbox.submit(body, search))
  }

  private fun serve(socket: Socket) {
    fun reply(type: String, body: ByteArray, gzip: Boolean = false, status: String = "200 OK") {
      val encoding = if (gzip) "Content-Encoding: gzip\r\n" else ""
      val head = "HTTP/1.1 $status\r\nContent-Type: $type\r\nContent-Length: ${body.size}\r\n" +
        "Cache-Control: no-store\r\nConnection: close\r\nReferrer-Policy: no-referrer\r\n" +
        "X-Content-Type-Options: nosniff\r\n$encoding\r\n"
      socket.getOutputStream().apply { write(head.toByteArray()); write(body); flush() }
    }
    fun missing() = reply("text/html; charset=utf-8", expired, status = "404 Not Found")
    val route = route(socket) ?: return missing()
    route.post?.let { return reply("application/json", it.data.toByteArray(), status = it.status) }
    val target = route.target
    val path = target.substringBefore('?')
    when {
      path == root -> reply("text/html; charset=utf-8", html, true)
      path == "$root/state" -> reply("application/json", poll(route.guest, target.substringAfter("?since=", "").toLongOrNull()).toByteArray())
      path == "$root/catalogue" -> if (ended) reply("application/json", "[]".toByteArray())
        else reply("application/json", songs, true)
      !ended && path == "$root/covers" -> {
        val answer = covers.answer(coverIds(target) ?: return missing())
        // The party can end while the covers are being read.
        if (ended) missing() else reply("application/json", answer.toByteArray())
      }
      else -> missing()
    }
  }

  /** The songs a batch asks for; null when it isn't a well-formed one. */
  private fun coverIds(target: String): List<String>? =
    target.substringAfter("?ids=", "").split(',').takeIf { ids ->
      ids.size <= PartyCovers.BATCH && ids.all(SONG_ID::matches)
    }?.distinct()

  private companion object {
    val SONG_ID = Regex("[A-Za-z0-9_-]{1,64}")
  }

  private fun gzip(text: String): ByteArray = ByteArrayOutputStream().apply {
    GZIPOutputStream(this).use { it.write(text.toByteArray()) }
  }.toByteArray()
}
