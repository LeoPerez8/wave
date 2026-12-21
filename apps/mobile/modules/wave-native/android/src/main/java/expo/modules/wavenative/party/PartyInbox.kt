package expo.modules.wavenative.party

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject

internal data class GuestPost(val id: String, val guest: String, val name: String?)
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

  fun submit(bytes: ByteArray): PartyReply {
    val bad = PartyReply("400 Bad Request")
    val post = runCatching {
      val json = Json.parseToJsonElement(bytes.decodeToString(throwOnInvalidSequence = true)).jsonObject
      fun field(key: String) = (json[key] as? JsonPrimitive)?.takeIf { it.isString }?.content
      val id = field("id")?.takeIf { it in ids } ?: return bad
      val guest = field("guest")?.takeIf { browser.matches(it) } ?: return bad
      val name = field("name")?.replace(controls, "")?.trim()?.let {
        it.substring(0, it.offsetByCodePoints(0, minOf(24, it.codePointCount(0, it.length))))
      }
      GuestPost(id, guest, name)
    }.getOrNull() ?: return bad
    if (!take(post.guest)) return PartyReply("429 Too Many Requests")
    return deliver(post)?.let { PartyReply("200 OK", it) } ?: PartyReply("503 Service Unavailable")
  }
}
