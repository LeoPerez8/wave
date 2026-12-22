package expo.modules.wavenative.party

import java.io.Closeable
import java.util.Base64
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * The covers of the songs a party offers. A Library song's comes from its cached thumbnail
 * ([files], read by [read]), a YouTube Music result's from its [address], fetched by [download]
 * on threads of its own while [mayDownload]. An answer waits for those only a moment, so a slow
 * image server doesn't hold a connection guests need: the page asks again for the late ones.
 * Encoded covers stay in a bounded cache until [close].
 */
internal class PartyCovers(
  private val files: Map<String, String>,
  private val address: (String) -> String?,
  private val mayDownload: () -> Boolean,
  private val read: (String) -> ByteArray?,
  private val download: (String) -> ByteArray?,
  private val cacheBytes: Int = 8 * 1024 * 1024,
) : Closeable {
  private val lock = Object()
  private val cache = LinkedHashMap<String, ByteArray>(64, 0.75f, true)
  private var cached = 0
  private val loading = mutableSetOf<String>()
  private var closed = false
  private val downloads = ThreadPoolExecutor(THREADS, THREADS, 0L, TimeUnit.SECONDS, ArrayBlockingQueue(4 * BATCH))

  /**
   * `{ covers: { id: base64 JPEG }, later: [id] }`. An id in neither has no cover, or isn't a song
   * of this party.
   */
  fun answer(ids: List<String>): String {
    val online = ids.filter { it !in files && address(it) != null }
    val images = ids.filter(files::containsKey).associateWith { kept(it) ?: library(it) }.toMutableMap()
    val missing = online.filter { kept(it) == null }
    if (missing.isNotEmpty() && mayDownload()) {
      missing.forEach(::start)
      await(missing)
    }
    // YouTube Music can be turned off during the wait.
    for (id in online) if (address(id) != null) images[id] = kept(id)
    val encoder = Base64.getEncoder()
    return JsonObject(
      mapOf(
        "covers" to JsonObject(
          images.mapNotNull { (id, image) -> image?.let { id to JsonPrimitive(encoder.encodeToString(it)) } }.toMap(),
        ),
        "later" to JsonArray(images.filterValues { it == null }.keys.map(::JsonPrimitive)),
      ),
    ).toString()
  }

  private fun library(id: String): ByteArray? =
    runCatching { read(files.getValue(id)) }.getOrNull()?.also { keep(id, it) }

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
          val url = address(id)
          if (url != null && mayDownload()) runCatching { download(url) }.getOrNull()?.let { keep(id, it) }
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
