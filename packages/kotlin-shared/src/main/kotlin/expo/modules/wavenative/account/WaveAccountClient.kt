package expo.modules.wavenative.account

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

enum class WaveAccountFailure(val code: String, val notice: String) {
  /** The phone is offline: nothing changed. */
  OFFLINE("ERR_WAVE_OFFLINE", "Couldn't reach Wave's server without a connection"),
  /** The phone is online but the service didn't answer, or answered with a server error. */
  UNREACHABLE("ERR_WAVE_UNREACHABLE", "Wave's server didn't answer. Try again later"),
  /** The service didn't accept Google's ID token. */
  REJECTED("ERR_WAVE_REJECTED", "Wave's server didn't accept the Google sign-in"),
  /** The service's allowlist leaves this Google account out. */
  NOT_ALLOWED("ERR_WAVE_NOT_ALLOWED", "This Google account can't use Wave's server"),
  /** The service holds all the accounts it may, and this Google account has none yet. */
  ACCOUNTS_FULL("ERR_WAVE_ACCOUNTS_FULL", "Wave's server has no room for new accounts"),
  /** The service has made all the new accounts it may for now, and this Google account has none yet. */
  NEW_ACCOUNTS_PAUSED("ERR_WAVE_NEW_ACCOUNTS_PAUSED", "Wave's server isn't making new accounts today"),
  /** The account has all the sessions the service lets it have: the phones signed in to it stay signed in. */
  SESSIONS_FULL("ERR_WAVE_SESSIONS_FULL", "Too many phones are signed in to this Wave account"),
  /** There's no session to send the request with; nothing was sent. */
  SIGNED_OUT("ERR_WAVE_SIGNED_OUT", "Not signed in to a Wave account"),
  /** The service stopped accepting the session (a 401): the app is signed out. */
  SESSION_ENDED("ERR_WAVE_SESSION_ENDED", "Your Wave session ended. Sign in again"),
  /** JS asked for a route it may not send to (sessions or the account). */
  FORBIDDEN_REQUEST("ERR_WAVE_FORBIDDEN_REQUEST", "That request isn't allowed"),
  /** The phone has no Google account to sign in with. */
  NO_GOOGLE_ACCOUNT("ERR_WAVE_NO_GOOGLE_ACCOUNT", "Add a Google account to this phone to sign in"),
  /** Google's sign-in failed. */
  GOOGLE("ERR_WAVE_GOOGLE", "Google's sign-in didn't work. Try again"),
  /** The service didn't take Google's fresh sign-in as this account's (another Google account): nothing was deleted. */
  GOOGLE_NOT_CONFIRMED("ERR_WAVE_GOOGLE_NOT_CONFIRMED", "Google didn't confirm this Wave account"),
}

class WaveAccountException(val failure: WaveAccountFailure, cause: Throwable? = null) : IOException(failure.notice, cause)

/** What Google's account picker answered: the ID token for Wave's web client and who it's for. */
data class GoogleIdentity(val idToken: String, val email: String?, val name: String?, val photoUrl: String?) {
  override fun toString() = "GoogleIdentity(email=$email, name=$name)"
}

/** The service's answer to an authenticated request. */
data class WaveResponse(val status: Int, val body: String) {
  fun toMap(): Map<String, Any?> = mapOf("status" to status, "body" to body)
}

/**
 * Wave's side of the sync service: signs in with a Google ID token, holds the session token it
 * answers (in [store], never handed to JS) and sends requests with it. Signed out, it sends
 * nothing. A 401 to the session ends it: the app is signed out and [subscribe]rs hear so.
 */
class WaveAccountClient(
  private val store: WaveAccountStore,
  private val online: () -> Boolean,
  private val timeoutMs: Int = 20_000,
) {
  private val listeners = CopyOnWriteArrayList<(WaveSessionState) -> Unit>()

  fun session(): WaveSessionState = store.load()

  /** Hears every change of session: sign-in, sign-out, deletion and the service ending it. */
  fun subscribe(listener: (WaveSessionState) -> Unit): () -> Unit {
    listeners.add(listener)
    return { listeners.remove(listener) }
  }

  /** Trades Google's ID token for a session with the service at [serviceUrl], and keeps it. */
  fun signIn(serviceUrl: String, identity: GoogleIdentity): WaveSessionState {
    val body = buildJsonObject { put("idToken", identity.idToken) }.toString()
    val response = exchange("POST", serviceUrl.trimEnd('/') + "/v1/session", null, body.encodeToByteArray(), "application/json")
    when {
      response.status in 400..499 && response.limit() == "maxAccounts" ->
        throw WaveAccountException(WaveAccountFailure.ACCOUNTS_FULL)
      response.status in 400..499 && response.limit() == "maxNewAccountsPerDay" ->
        throw WaveAccountException(WaveAccountFailure.NEW_ACCOUNTS_PAUSED)
      response.status in 400..499 && response.limit() == "maxSessionsPerAccount" ->
        throw WaveAccountException(WaveAccountFailure.SESSIONS_FULL)
      response.status == 403 -> throw WaveAccountException(WaveAccountFailure.NOT_ALLOWED)
      response.status in 400..499 -> throw WaveAccountException(WaveAccountFailure.REJECTED)
      response.status !in 200..299 -> throw WaveAccountException(WaveAccountFailure.UNREACHABLE)
    }
    val answer = runCatching { Json.parseToJsonElement(response.body) as JsonObject }.getOrNull()
    val token = answer?.text("sessionToken")?.takeIf(String::isNotBlank)
      ?: throw WaveAccountException(WaveAccountFailure.UNREACHABLE)
    val email = answer.text("email") ?: identity.email ?: throw WaveAccountException(WaveAccountFailure.UNREACHABLE)
    val session = WaveSessionState.SignedIn(serviceUrl.trimEnd('/'), token, WaveAccountInfo(email, identity.name, identity.photoUrl))
    change(session)
    return session
  }

  /** Ends the session on the service when it can, and forgets it on the phone either way. */
  fun signOut(): WaveSessionState {
    val session = store.load()
    if (session is WaveSessionState.SignedIn)
      runCatching { exchange("DELETE", session.serviceUrl + "/v1/session", session.token, null, null) }
    change(WaveSessionState.SignedOut)
    return WaveSessionState.SignedOut
  }

  /**
   * Deletes the account and everything the service has of it, then signs out; the phone keeps its
   * own. The service needs [identity], a fresh Google sign-in to the account's own Google account,
   * besides the session; one it doesn't take keeps the account and the session.
   */
  fun deleteAccount(identity: GoogleIdentity): WaveSessionState {
    val body = buildJsonObject { put("idToken", identity.idToken) }.toString()
    val response = sendEndingOnly("DELETE", "/v1/account", body) ?: return store.load()
    if (response.status == 401) throw WaveAccountException(WaveAccountFailure.GOOGLE_NOT_CONFIRMED)
    if (response.status !in 200..299) throw WaveAccountException(WaveAccountFailure.UNREACHABLE)
    change(WaveSessionState.SignedOut)
    return WaveSessionState.SignedOut
  }

  /** Ends every session of the account on the service, this phone's too, then signs out. */
  fun signOutEverywhere(): WaveSessionState {
    val response = sendEndingOnly("DELETE", "/v1/sessions", null) ?: return store.load()
    if (response.status !in 200..299) throw WaveAccountException(WaveAccountFailure.UNREACHABLE)
    change(WaveSessionState.SignedOut)
    return WaveSessionState.SignedOut
  }

  /** [send], but null when the service had already ended the session (the app now shows it ended). */
  private fun sendEndingOnly(method: String, path: String, body: String?): WaveResponse? =
    try { send(method, path, body) }
    catch (e: WaveAccountException) {
      if (e.failure == WaveAccountFailure.SESSION_ENDED) null else throw e
    }

  /**
   * A request JS sends with the session it can't see: only a push (`POST /v1/push`), a pull
   * (`GET /v1/pull`), one of the Genius requests the Lyrics view makes (`GET /v1/genius/…`,
   * Core's `geniusProxy.ts`), or one of a show check's requests
   * (`GET /v1/shows`, `GET /v1/shows/calendar` or `GET /v1/ticketmaster/…`), one of the collaborative
   * playlists' and public orbits' requests (Core's `isCollaborationRequest`, the same patterns as
   * [COLLABORATION]), a Timeline page, part or write ([timelineRequest]),
   * the update pass (a bodyless `GET /v1/update-pass`), a page of the community gallery (a
   * bodyless `GET /v1/looks`, so the service leaves out the account's own Looks), or an apply of
   * a community Look (`POST /v1/looks/apply` with its body). Sessions
   * go between native code and the service.
   */
  fun request(method: String, path: String, body: String?): WaveResponse {
    val allowed = (method == "POST" && path == "/v1/push") ||
      timelineRequest(method, path, body) ||
      (method == "POST" && path == LOOK_APPLY_PATH && body != null) ||
      (method == "GET" && (
        (body == null && (path == UPDATE_PASS_PATH || LOOK_GALLERY.matches(path) ||
          SHOWS.matches(path) || path == "/v1/shows/calendar")) ||
          PULL.matches(path) || (GENIUS + TICKETMASTER).any { it.matches(path) }
      )) ||
      COLLABORATION.any { (allowedMethod, pattern) -> allowedMethod == method && pattern.matches(path) }
    if (!allowed) throw WaveAccountException(WaveAccountFailure.FORBIDDEN_REQUEST)
    return send(method, path, body)
  }

  /**
   * Uploads [gzip], the app log's newest entries compressed (`POST /v1/logs`), with the session.
   * Sent as `application/gzip` with no `Content-Encoding`, so nothing on the way inflates it.
   * A 401 ends the session, as for any request.
   */
  fun sendLog(gzip: ByteArray): WaveResponse = send("POST", LOGS_PATH, gzip, "application/gzip")

  /**
   * Sends [body] (JSON) to [path] on the service with the session. Answers whatever the service
   * did, but a 401 for the session, which ends it. A 401 for an ID token (Delete Account's fresh
   * Google sign-in) is the token's refusal and comes back like any other answer.
   */
  private fun send(method: String, path: String, body: String?): WaveResponse =
    send(method, path, body?.encodeToByteArray(), "application/json")

  private fun send(method: String, path: String, body: ByteArray?, contentType: String): WaveResponse {
    // A validated Timeline query can contain consecutive dots in the playlist id.
    val route = if (path.startsWith("/v1/timeline?")) path.substringBefore('?') else path
    if (!route.startsWith("/v1/") || ".." in route || "//" in route) throw WaveAccountException(WaveAccountFailure.FORBIDDEN_REQUEST)
    val session = store.load() as? WaveSessionState.SignedIn ?: throw WaveAccountException(WaveAccountFailure.SIGNED_OUT)
    val response = exchange(method, session.serviceUrl + path, session.token, body, contentType)
    if (response.status == 401 && !refusesIdToken(response)) {
      end(session)
      throw WaveAccountException(WaveAccountFailure.SESSION_ENDED)
    }
    if (path == UPDATE_PASS_PATH && store.load() != session)
      throw WaveAccountException(WaveAccountFailure.SESSION_ENDED)
    return response
  }

  /** Ends [session] if it's still the phone's: a sign-out and sign-in meanwhile keeps the new one. */
  private fun end(session: WaveSessionState.SignedIn) {
    val ended = synchronized(this) {
      val current = store.load()
      if (current !is WaveSessionState.SignedIn || current.token != session.token) return
      WaveSessionState.Ended(current.account).also(store::save)
    }
    listeners.forEach { it(ended) }
  }

  private fun change(session: WaveSessionState) {
    synchronized(this) { store.save(session) }
    listeners.forEach { it(session) }
  }

  private fun exchange(method: String, url: String, token: String?, body: ByteArray?, contentType: String?): WaveResponse {
    val connection = try { URL(url).openConnection() as HttpURLConnection }
    catch (e: Exception) { throw WaveAccountException(WaveAccountFailure.UNREACHABLE, e) }
    try {
      connection.requestMethod = method
      connection.connectTimeout = timeoutMs
      connection.readTimeout = timeoutMs
      connection.instanceFollowRedirects = false
      connection.useCaches = false
      connection.setRequestProperty("Accept", "application/json")
      if (token != null) connection.setRequestProperty("Authorization", "Bearer $token")
      if (body != null) {
        connection.doOutput = true
        connection.setRequestProperty("Content-Type", contentType ?: "application/json")
        // No streaming mode: with it, a 401 comes back without its body, and the body is what
        // tells an ID token's refusal from the session's (see refusesIdToken).
        connection.outputStream.use { it.write(body) }
      }
      val status = connection.responseCode
      val stream = if (status >= 400) connection.errorStream else connection.inputStream
      return WaveResponse(status, stream?.use { it.readBytes().decodeToString() } ?: "")
    } catch (e: IOException) {
      throw WaveAccountException(if (online()) WaveAccountFailure.UNREACHABLE else WaveAccountFailure.OFFLINE, e)
    } finally { connection.disconnect() }
  }

  private fun refusesIdToken(response: WaveResponse): Boolean {
    val answer = runCatching { Json.parseToJsonElement(response.body) as JsonObject }.getOrNull()
    return answer?.text("error") in ID_TOKEN_REFUSALS
  }

  /** The limit a `{ "error": "limit", "limit": "<name>" }` answer names. */
  private fun WaveResponse.limit(): String? {
    val answer = runCatching { Json.parseToJsonElement(body) as? JsonObject }.getOrNull() ?: return null
    return if (answer.text("error") == "limit") answer.text("limit") else null
  }

  private fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content

  private companion object {
    const val UPDATE_PASS_PATH = "/v1/update-pass"
    const val LOOK_APPLY_PATH = "/v1/looks/apply"
    const val LOGS_PATH = "/v1/logs"
    val ID_TOKEN_REFUSALS = setOf("invalid_id_token", "id_token_required")
    // syncCycle reads a page or one part. Both action and visibility writes use the bare query.
    val TIMELINE = Regex("""/v1/timeline\?playlist=([^&]+)(&(?:since=[0-9]{1,15}(?:&hiddenSince=[0-9]{1,15})?|sequence=[0-9]{1,15}&part=[0-9]{1,5}))?""")
    fun timelineRequest(method: String, path: String, body: String?): Boolean {
      val match = TIMELINE.matchEntire(path) ?: return false
      if (match.groups[2] == null) {
        if (method != "PUT" || body == null) return false
      } else if (method != "GET" || body != null) return false
      val encoded = match.groupValues[1]
      val id = try { java.net.URLDecoder.decode(encoded, "UTF-8") } catch (_: IllegalArgumentException) { return false }
      // Match encodeURIComponent, including its unescaped punctuation.
      return id.length in 1..16_384 && java.net.URLEncoder.encode(id, "UTF-8")
        .replace("+", "%20").replace("%21", "!").replace("%27", "'")
        .replace("%28", "(").replace("%29", ")").replace("%7E", "~") == encoded
    }

    val PULL = Regex("""^/v1/pull(\?since=[0-9A-Za-z_-]*)?$""")
    /** Core's `lookGalleryPath`: a sort, a cursor (an offset), both or neither. */
    val LOOK_GALLERY = Regex("""^/v1/looks(\?sort=(popular|new)(&cursor=[0-9]{1,6})?|\?cursor=[0-9]{1,6})?$""")
    /** Core's `geniusSearchPath` (its text as `encodeURIComponent` writes it), `geniusSongPath` and `geniusReferentsPath`. */
    val GENIUS = listOf(
      Regex("""^/v1/genius/search\?q=[A-Za-z0-9%._~!*'()-]{1,6000}$"""),
      Regex("""^/v1/genius/song\?id=[1-9][0-9]{0,15}$"""),
      Regex("""^/v1/genius/referents\?song=[1-9][0-9]{0,15}&page=([1-9]|1[0-9]|20)$"""),
    )
    val SHOWS = Regex("""^/v1/shows\?artist=[A-Za-z0-9%._~!*'()-]{1,4500}&countryCode=[A-Z]{2}$""")
    /** Core's `ticketmasterAttractionsPath` (the name as `encodeURIComponent` writes it) and `ticketmasterEventsPath`. */
    val TICKETMASTER = listOf(
      Regex("""^/v1/ticketmaster/attractions\?keyword=[A-Za-z0-9%._~!*'()-]{1,4500}$"""),
      Regex("""^/v1/ticketmaster/events\?attractionId=[A-Za-z0-9_-]{1,64}&countryCode=[A-Z]{2}$"""),
    )
    /** An id or cursor as the collaboration routes take it in a query (Core's `ID`). */
    const val ID = "[0-9A-Za-z_-]{1,128}"
    /** An invite search's text as `encodeURIComponent` writes it (Core's `SEARCH_TEXT`). */
    const val SEARCH_TEXT = "[0-9A-Za-z%_.!~*'()-]{0,1800}"
    /** Core's `isCollaborationRequest`: the account's name, collaborations, the invite search and invites, a member's push and pull, public orbits, Listening now. */
    val COLLABORATION = listOf(
      "PUT" to Regex("""^/v1/account/name$"""),
      "POST" to Regex("""^/v1/collaboration$"""),
      "DELETE" to Regex("""^/v1/collaboration\?playlist=$ID$"""),
      "GET" to Regex("""^/v1/collaboration/members\?playlist=$ID$"""),
      "DELETE" to Regex("""^/v1/collaboration/members\?playlist=$ID&account=$ID$"""),
      "DELETE" to Regex("""^/v1/collaboration/membership\?playlist=$ID$"""),
      "GET" to Regex("""^/v1/accounts/search\?q=$SEARCH_TEXT$"""),
      "POST" to Regex("""^/v1/collaboration/invites$"""),
      "DELETE" to Regex("""^/v1/collaboration/invites\?playlist=$ID&account=$ID$"""),
      "GET" to Regex("""^/v1/collaboration/invites\?playlist=$ID$"""),
      "GET" to Regex("""^/v1/invites$"""),
      "POST" to Regex("""^/v1/invites/accept$"""),
      "POST" to Regex("""^/v1/invites/decline$"""),
      "POST" to Regex("""^/v1/collaboration/push\?playlist=$ID$"""),
      "GET" to Regex("""^/v1/collaboration/pull\?playlist=$ID(&since=$ID)?$"""),
      "PUT" to Regex("""^/v1/orbit$"""),
      "DELETE" to Regex("""^/v1/orbit$"""),
      "GET" to Regex("""^/v1/orbits$"""),
      "POST" to Regex("""^/v1/listening$"""),
      "GET" to Regex("""^/v1/listening$"""),
    )
  }
}
