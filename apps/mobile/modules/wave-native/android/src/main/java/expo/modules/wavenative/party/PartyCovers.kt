package expo.modules.wavenative.party

import expo.modules.wavenative.player.PlayerMediaItems
import java.io.Closeable
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * The covers of the songs a party offers, and of the song [playing]. A Library song's comes from
 * its cached thumbnail ([files], read by [read]), a YouTube Music result's from its [address],
 * fetched by [download] on threads of its own while [mayDownload]. An answer waits for those only
 * a moment, so a slow image server doesn't hold a connection guests need: the page asks again for
 * the late ones.
 * Encoded covers stay in a bounded cache until [close].
 */
internal class PartyCovers(
  private val files: Map<String, String>,
  private val address: (String) -> String?,
  private val read: (String) -> ByteArray?,
  private val download: (String) -> ByteArray?,
  private val cacheBytes: Int = 8 * 1024 * 1024,
) : Closeable {
  private val lock = Object()
  private val cache = LinkedHashMap<String, ByteArray>(64, 0.75f, true)
  private var cached = 0
  private val loading = mutableSetOf<String>()
  private var closed = false
  /** Whether the owner's mobile data choice lets the phone download covers now. */
  @Volatile var mayDownload = false

  private class Playing(val entry: String?, val artwork: String, val id: String)
  @Volatile private var playing: Playing? = null

  /**
   * The id that gets the cover of the playing queue [entry], a song the party doesn't offer, and
   * is good for nothing else. [artwork] is a file or an address. A null one, as another song's,
   * withdraws the id given before.
   */
  fun playing(entry: String?, artwork: String?): String? = synchronized(lock) {
    val before = playing
    if (closed || artwork == null) playing = null
    else if (before == null || before.entry != entry || before.artwork != artwork) {
      val id = ByteArray(16).also { SecureRandom().nextBytes(it) }
      playing = Playing(entry, artwork, Base64.getUrlEncoder().withoutPadding().encodeToString(id))
    }
    playing?.id
  }

  private fun source(id: String): String? =
    files[id] ?: address(id) ?: playing?.takeIf { it.id == id }?.artwork

  private val downloads = ThreadPoolExecutor(THREADS, THREADS, 0L, TimeUnit.SECONDS, ArrayBlockingQueue(4 * BATCH))

  /**
   * `{ covers: { id: base64 JPEG }, later: [id], held: [id] }`. The held ones wait until the phone
   * [mayDownload]. An id in none has no cover, or isn't a song of this party.
   */
  fun answer(ids: List<String>): String {
    val sources = ids.mapNotNull { id -> source(id)?.let { id to it } }
    val (addresses, paths) = sources.partition { (_, source) -> PlayerMediaItems.isAddress(source) }
    val images = paths.associate { (id, path) -> id to (kept(id) ?: library(id, path)) }.toMutableMap()
    val online = addresses.map { it.first }
    val missing = online.filter { kept(it) == null }
    if (missing.isNotEmpty() && mayDownload) {
      missing.forEach(::start)
      await(missing)
    }
    // YouTube Music can be turned off, or the song change, during the wait.
    for (id in online) if (source(id) != null) images[id] = kept(id)
    val (held, later) = images.filterValues { it == null }.keys.partition { it in online && !mayDownload }
    val encoder = Base64.getEncoder()
    return JsonObject(
      mapOf(
        "covers" to JsonObject(
          images.mapNotNull { (id, image) -> image?.let { id to JsonPrimitive(encoder.encodeToString(it)) } }.toMap(),
        ),
        "later" to JsonArray(later.map(::JsonPrimitive)),
        "held" to JsonArray(held.map(::JsonPrimitive)),
      ),
    ).toString()
  }

  private fun library(id: String, path: String): ByteArray? =
    runCatching { read(path) }.getOrNull()?.also { keep(id, it) }

  private fun kept(id: String): ByteArray? = synchronized(lock) { cache[id] }

  private fun keep(id: String, image: ByteArray) = synchronized(lock) {
    if (closed) return
    cached += image.size - (cache.put(id, image)?.size ?: 0)
    val oldest = cache.entries.iterator()
    while (cached > cacheBytes && oldest.hasNext()) {
      cached -= oldest.next().value.size
      oldest.remove()
    }
  }

  private fun start(id: String) {
    synchronized(lock) { if (closed || !loading.add(id)) return }
    try {
      downloads.execute {
        try {
          val url = source(id)
          if (url != null && mayDownload) runCatching { download(url) }.getOrNull()?.let { keep(id, it) }
        } finally {
          loaded(id)
        }
      }
    } catch (_: RejectedExecutionException) {
      loaded(id)
    }
  }

  private fun loaded(id: String) = synchronized(lock) {
    loading.remove(id)
    lock.notifyAll()
  }

  private fun await(ids: List<String>) = synchronized(lock) {
    val deadline = System.nanoTime() + WAIT_MS * 1_000_000L
    while (!closed && ids.any(loading::contains)) {
      val left = (deadline - System.nanoTime()) / 1_000_000L
      if (left <= 0) break
      lock.wait(left)
    }
  }

  override fun close() {
    synchronized(lock) {
      closed = true
      playing = null
      cache.clear()
      cached = 0
      lock.notifyAll()
    }
    downloads.shutdownNow()
  }

  companion object {
    /** The most covers one request may ask for (`partyCovers.ts` asks for as many). */
    const val BATCH = 24
    const val WAIT_MS = 1000L
    private const val THREADS = 6
  }
}
