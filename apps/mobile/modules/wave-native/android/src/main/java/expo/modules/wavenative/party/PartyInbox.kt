package expo.modules.wavenative.party

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.jsonObject

internal data class GuestPost(val id: String, val guest: String, val name: String?, val query: String? = null)
internal data class PartyReply(val status: String, val data: String = "{}")

/** Only catalogue tokens cross this boundary. Browser ids are private to the host. */
internal class PartyInbox(
  private val ids: Set<String>,
  private val now: () -> Long,
  private val deliver: (GuestPost) -> String?,
) {
  private val recent = mutableMapOf<String, Long>()
  private val browser = Regex("[a-f0-9]{32}")
  private val controls = Regex("[\\p{Cc}\\u061c\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]")

  @Synchronized private fun take(guest: String): Boolean {
    val time = now()
    recent.entries.removeAll { time - it.value >= 5000 }
    if (guest in recent) return false
    recent[guest] = time
    return true
  }

  private val searches = mutableMapOf<String, ArrayDeque<Long>>()
  private val tracks = linkedMapOf<String, String>()
  /** The cover's address by result token. */
  private val covers = mutableMapOf<String, String>()
  private val publicFields = setOf("id", "title", "credit", "album", "durationMs")
  private val unavailable = PartyReply("200 OK", """{"unavailable":true}""")
  @Volatile var enabled = false
    private set
  /** Whether the owner's mobile data choice lets the phone download covers now. */
  @Volatile var downloadsCovers = false
  @Volatile var generation = 0L
    private set

  @Synchronized fun allowSearch(on: Boolean) {
    if (on == enabled) return
    enabled = on
    if (!on) {
      tracks.clear()
      covers.clear()
    }
    generation++
  }

  @Synchronized fun cover(id: String): String? = covers[id]
  @Synchronized fun stream(trackId: String) = tracks[trackId]
  @Synchronized private fun offered(id: String) = id in ids || (enabled && id in tracks.values)

  @Synchronized private fun searchTurn(guest: String): Boolean {
    if (!enabled) return false
    val time = now()
    searches.entries.removeAll { it.value.last() <= time - 60000 }
    if (guest !in searches && searches.size >= 256) return false
    val window = searches.getOrPut(guest) { ArrayDeque() }
    while (window.isNotEmpty() && window.first() <= time - 60000) window.removeFirst()
    if (window.size >= 20 || (window.isNotEmpty() && time - window.last() < 3000)) return false
    window.addLast(time)
    return true
  }

  /** Only the host can resolve a result to a stream. Whitelist every field sent over HTTP. */
  @Synchronized private fun results(json: String): PartyReply {
    if (!enabled) return unavailable
    return runCatching {
      val songs = Json.parseToJsonElement(json).jsonObject["songs"]?.jsonArray ?: return unavailable
      var changed = false
      val page = songs.map {
        val song = it.jsonObject
        val track = song.getValue("trackId").jsonPrimitive.content
        val token = song.getValue("id").jsonPrimitive.content
        val previous = tracks.remove(track)
        if (previous != token) {
          changed = true
          previous?.let(covers::remove)
        }
        tracks[track] = token
        (song["cover"] as? JsonPrimitive)?.takeIf { it.isString }?.let { covers[token] = it.content }
        if (tracks.size > 4000) tracks.remove(tracks.keys.first())?.let(covers::remove)
        JsonObject(song.filterKeys { field -> field in publicFields })
      }
      if (changed) generation++
      PartyReply("200 OK", JsonObject(mapOf("songs" to JsonArray(page))).toString())
    }.getOrDefault(unavailable)
  }

  fun submit(bytes: ByteArray, search: Boolean = false): PartyReply {
    val bad = PartyReply("400 Bad Request")
    val post = runCatching {
      val json = Json.parseToJsonElement(bytes.decodeToString(throwOnInvalidSequence = true)).jsonObject
      fun field(key: String) = (json[key] as? JsonPrimitive)?.takeIf { it.isString }?.content
      val guest = field("guest")?.takeIf { browser.matches(it) } ?: return bad
      if (search) {
        val query = field("query")?.trim()?.takeIf { it.length in 1..120 && !controls.containsMatchIn(it) } ?: return bad
        return@runCatching GuestPost("", guest, null, query)
      }
      val id = field("id")?.takeIf(::offered) ?: return bad
      val name = field("name")?.replace(controls, "")?.trim()?.let {
        it.substring(0, it.offsetByCodePoints(0, minOf(24, it.codePointCount(0, it.length))))
      }
      GuestPost(id, guest, name)
    }.getOrNull() ?: return bad
    if (search) {
      if (!searchTurn(post.guest)) return unavailable
      return deliver(post)?.let(::results) ?: unavailable
    }
    if (!take(post.guest)) return PartyReply("429 Too Many Requests")
    return deliver(post)?.let { PartyReply("200 OK", it) } ?: PartyReply("503 Service Unavailable")
  }
}
