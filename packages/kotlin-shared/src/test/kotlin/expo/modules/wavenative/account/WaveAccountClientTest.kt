package expo.modules.wavenative.account

import java.io.File
import java.nio.file.Files
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class WaveAccountClientTest {
  private val folder: File = Files.createTempDirectory("wave-account").toFile()
  private val file = folder.resolve("wave-account-session")
  private var online = true
  private val ana = GoogleIdentity("fixture-id-token", "ana@example.com", "Ana Lima", "https://lh3.googleusercontent.com/a/ana")
  private val anaAccount = WaveAccountInfo("ana@example.com", "Ana Lima", "https://lh3.googleusercontent.com/a/ana")

  private fun client() = WaveAccountClient(WaveAccountStore(file, TestCipher.sameKey), online = { online }, timeoutMs = 2_000)

  private fun signedIn(service: FakeWaveService): WaveAccountClient {
    WaveAccountStore(file, TestCipher.sameKey).save(WaveSessionState.SignedIn(service.url, "fixture-session-token", anaAccount))
    return client()
  }

  private fun failure(block: () -> Unit): WaveAccountFailure =
    assertThrows(WaveAccountException::class.java) { block() }.failure

  @After fun cleanUp() { folder.deleteRecursively() }

  @Test fun `signing in sends the ID token once and keeps the session it answers`() {
    FakeWaveService { Reply(200, """{"sessionToken":"fixture-session-token","email":"ana@example.com"}""") }.use { service ->
      val session = client().signIn(service.url, ana)
      assertEquals(WaveSessionState.SignedIn(service.url, "fixture-session-token", anaAccount), session)
      assertEquals(1, service.received.size)
      val request = service.received.single()
      assertEquals("POST" to "/v1/session", request.method to request.path)
      assertEquals("""{"idToken":"fixture-id-token"}""", request.body)
      assertEquals(session, client().session())
    }
  }

  @Test fun `what JS sees of a session never has the token`() {
    val state = WaveSessionState.SignedIn("https://sync.example", "fixture-session-token", anaAccount)
    assertEquals(mapOf("status" to "signedIn", "account" to anaAccount.toMap()), state.toMap())
    assertFalse(state.toString().contains("fixture-session-token"))
  }

  @Test fun `the email the service answers is the account's`() {
    FakeWaveService { Reply(200, """{"sessionToken":"fixture-session-token","email":"ana@service.example"}""") }.use { service ->
      val session = client().signIn(service.url, ana.copy(email = null))
      assertEquals("ana@service.example", (session as WaveSessionState.SignedIn).account.email)
    }
  }

  @Test fun `an ID token the service turns down leaves the phone as it was`() {
    FakeWaveService { Reply(401, """{"error":"invalid_id_token"}""") }.use { service ->
      WaveAccountStore(file, TestCipher.sameKey).save(WaveSessionState.Ended(anaAccount))
      assertEquals(WaveAccountFailure.REJECTED, failure { client().signIn(service.url, ana) })
      assertEquals(WaveSessionState.Ended(anaAccount), client().session())
    }
  }

  @Test fun `an account the allowlist leaves out is told so`() {
    FakeWaveService { Reply(403, """{"error":"not_allowed"}""") }.use { service ->
      assertEquals(WaveAccountFailure.NOT_ALLOWED, failure { client().signIn(service.url, ana) })
      assertEquals(WaveSessionState.SignedOut, client().session())
    }
  }

  @Test fun `the service's account limits each say which, and leave the phone as it was`() {
    val limits = listOf(
      Reply(403, """{"error":"limit","limit":"maxAccounts"}""") to WaveAccountFailure.ACCOUNTS_FULL,
      Reply(429, """{"error":"limit","limit":"maxNewAccountsPerDay"}""") to WaveAccountFailure.NEW_ACCOUNTS_PAUSED,
      Reply(403, """{"error":"limit","limit":"maxSessionsPerAccount"}""") to WaveAccountFailure.SESSIONS_FULL,
      Reply(429, """{"error":"limit","limit":"maxSignInsPerMinute"}""") to WaveAccountFailure.REJECTED,
    )
    for ((reply, expected) in limits) {
      FakeWaveService { reply }.use { service ->
        assertEquals(expected, failure { client().signIn(service.url, ana) })
        assertEquals(WaveSessionState.SignedOut, client().session())
      }
    }
  }

  @Test fun `a sign-in past the account's sessions keeps the phone's session and sends it nowhere`() {
    FakeWaveService { Reply(403, """{"error":"limit","limit":"maxSessionsPerAccount"}""") }.use { service ->
      val kept = WaveSessionState.SignedIn(service.url, "fixture-session-token", anaAccount)
      WaveAccountStore(file, TestCipher.sameKey).save(kept)
      val heard = mutableListOf<WaveSessionState>()
      val client = client().also { it.subscribe { state -> heard.add(state) } }
      assertEquals(WaveAccountFailure.SESSIONS_FULL, failure { client.signIn(service.url, ana) })
      assertEquals(kept, client().session())
      assertTrue(heard.isEmpty())
      val request = service.received.single()
      assertEquals(null, request.headers["authorization"])
      assertFalse(request.body.contains("fixture-session-token"))
      assertFalse(WaveAccountFailure.SESSIONS_FULL.notice.contains("fixture-session-token"))
    }
  }

  @Test fun `signing in offline says so, and a service that doesn't answer online says that`() {
    val nowhere = FakeWaveService.closedUrl()
    online = false
    assertEquals(WaveAccountFailure.OFFLINE, failure { client().signIn(nowhere, ana) })
    online = true
    assertEquals(WaveAccountFailure.UNREACHABLE, failure { client().signIn(nowhere, ana) })
    assertEquals(WaveSessionState.SignedOut, client().session())
  }

  @Test fun `a server error at sign-in is the service failing`() {
    FakeWaveService { Reply(500, """{"error":"internal"}""") }.use { service ->
      assertEquals(WaveAccountFailure.UNREACHABLE, failure { client().signIn(service.url, ana) })
    }
  }

  @Test fun `signed out, a request sends nothing`() {
    FakeWaveService().use { service ->
      assertEquals(WaveAccountFailure.SIGNED_OUT, failure { client().request("GET", "/v1/pull", null) })
      WaveAccountStore(file, TestCipher.sameKey).save(WaveSessionState.Ended(anaAccount))
      assertEquals(WaveAccountFailure.SIGNED_OUT, failure { client().request("GET", "/v1/pull", null) })
      assertEquals(WaveAccountFailure.SIGNED_OUT, failure { client().deleteAccount(ana) })
      assertTrue(service.received.isEmpty())
    }
  }

  @Test fun `a request goes with the session token and comes back as the service answered`() {
    FakeWaveService { Reply(200, """{"accepted":{"songs":1}}""") }.use { service ->
      val response = signedIn(service).request("POST", "/v1/push", """{"songs":[]}""")
      assertEquals(WaveResponse(200, """{"accepted":{"songs":1}}"""), response)
      val request = service.received.single()
      assertEquals("POST" to "/v1/push", request.method to request.path)
      assertEquals("Bearer fixture-session-token", request.headers["authorization"])
      assertEquals("application/json", request.headers["content-type"])
      assertEquals("""{"songs":[]}""", request.body)
    }
  }

  @Test fun `a pull keeps its cursor`() {
    FakeWaveService { Reply(200, """{"cursor":"7","more":false}""") }.use { service ->
      signedIn(service).request("GET", "/v1/pull?since=6", null)
      assertEquals("/v1/pull?since=6", service.received.single().path)
    }
  }

  @Test fun `Timeline forwards pages, parts and JSON writes only`() {
    FakeWaveService { Reply(200, "{}") }.use { service ->
      val client = signedIn(service)
      val path = "/v1/timeline?playlist=5f0c1a2b3c4d5e6f708192a3b4c5d6e7"
      val page = "/v1/timeline?playlist=mix%3A..%20caf%C3%A9&since=0"
      val hiddenPage = "$page&hiddenSince=123456789012345"
      val firstHiddenPage = "$path&since=123456789012345&hiddenSince=0"
      val part = "$path&sequence=123456789012345&part=99999"
      val body = """{"part":0,"before":[],"after":[]}"""
      client.request("GET", page, null)
      client.request("GET", hiddenPage, null)
      client.request("GET", firstHiddenPage, null)
      client.request("GET", part, null)
      client.request("PUT", path, body)
      assertEquals(
        listOf("GET" to page, "GET" to hiddenPage, "GET" to firstHiddenPage, "GET" to part, "PUT" to path),
        service.received.map { it.method to it.path },
      )
      assertEquals(body, service.received.last().body)
      assertEquals("application/json", service.received.last().headers["content-type"])
      for ((method, route, payload) in listOf(
        Triple("GET", path, null), Triple("GET", page, body), Triple("PUT", path, null),
        Triple("POST", path, body), Triple("PUT", part, body), Triple("GET", "$part&extra=x", null),
        Triple("GET", "$path&since=-1", null), Triple("GET", "$path&part=0", null),
        Triple("GET", "$path&sequence=1&part=100000", null),
        Triple("GET", "$path&sequence=1234567890123456&part=0", null),
        Triple("GET", "/v1/timeline?playlist=&since=0", null),
        Triple("GET", "/v1/timeline?playlist=%ZZ&since=0", null),
        Triple("GET", "$path&hiddenSince=1", null),
        Triple("GET", "$page&hiddenSince=", null),
        Triple("GET", "$page&hiddenSince=-1", null),
        Triple("GET", "$page&hiddenSince=1234567890123456", null),
        Triple("GET", "$hiddenPage&extra=x", null),
        Triple("GET", "$part&hiddenSince=1", null),
        Triple("GET", hiddenPage, body),
        Triple("PUT", hiddenPage, body),
        Triple("GET", "$path&since=1234567890123456", null),
        Triple("GET", "$path&since=0&part=0", null),
        Triple("PUT", "$path&since=0", body),
        Triple("GET", "/v1/timeline?playlist=a/b&since=0", null),
      )) assertEquals(WaveAccountFailure.FORBIDDEN_REQUEST, failure { client.request(method, route, payload) })
      assertEquals(5, service.received.size)
    }
  }

  @Test fun `JS requests outside the allowlist send nothing`() {
    FakeWaveService().use { service ->
      val client = signedIn(service)
      for ((method, path) in listOf("GET" to "/v1/private", "POST" to "/v1/session", "DELETE" to "/v1/account", "DELETE" to "/v1/sessions", "GET" to "https://elsewhere.example/v1/pull", "GET" to "/v1/pull/../private", "PUT" to "/v1/push"))
        assertEquals("$method $path", WaveAccountFailure.FORBIDDEN_REQUEST, failure { client.request(method, path, null) })
      assertTrue(service.received.isEmpty())
    }
  }

  @Test fun `JS can send the collaborative playlists' requests, with the session it never sees`() {
    FakeWaveService { Reply(200, "{}") }.use { service ->
      val client = signedIn(service)
      val list = "5f0c1a2b3c4d5e6f708192a3b4c5d6e7"
      val allowed = listOf(
        "PUT" to "/v1/account/name",
        "POST" to "/v1/collaboration",
        "DELETE" to "/v1/collaboration?playlist=$list",
        "GET" to "/v1/collaboration/members?playlist=$list",
        "DELETE" to "/v1/collaboration/members?playlist=$list&account=0b6e1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b",
        "DELETE" to "/v1/collaboration/membership?playlist=$list",
        "GET" to "/v1/accounts/search?q=Jo%C3%A3o%20Lima",
        "GET" to "/v1/accounts/search?q=",
        "POST" to "/v1/collaboration/invites",
        "DELETE" to "/v1/collaboration/invites?playlist=$list&account=0b6e1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b",
        "GET" to "/v1/collaboration/invites?playlist=$list",
        "GET" to "/v1/invites",
        "POST" to "/v1/invites/accept",
        "POST" to "/v1/invites/decline",
        "POST" to "/v1/collaboration/push?playlist=$list",
        "GET" to "/v1/collaboration/pull?playlist=$list",
        "GET" to "/v1/collaboration/pull?playlist=$list&since=17",
        "PUT" to "/v1/orbit",
        "DELETE" to "/v1/orbit",
        "GET" to "/v1/orbits",
        "POST" to "/v1/listening",
        "GET" to "/v1/listening",
      )
      for ((method, path) in allowed) {
        val body = if (method == "POST" || method == "PUT") "{}" else null
        val response = client.request(method, path, body)
        assertEquals("$method $path", 200, response.status)
        assertFalse(response.toMap().toString().contains("fixture-session-token"))
      }
      assertEquals(allowed, service.received.map { it.method to it.path })
      assertTrue(service.received.all { it.headers["authorization"] == "Bearer fixture-session-token" })
      for ((method, path) in listOf(
        "GET" to "/v1/collaboration",
        "PUT" to "/v1/collaboration",
        "GET" to "/v1/account/name",
        "DELETE" to "/v1/collaboration",
        "DELETE" to "/v1/collaboration?playlist=",
        "DELETE" to "/v1/collaboration?playlist=a/../../private",
        "DELETE" to "/v1/collaboration?playlist=a%2F..",
        "GET" to "/v1/collaboration/members?playlist=a&account=b",
        "DELETE" to "/v1/collaboration/members?playlist=a",
        "POST" to "/v1/invite?token=abc",
        "GET" to "/v1/invite",
        "POST" to "/v1/invite",
        "POST" to "/v1/invite/join",
        "POST" to "/v1/collaboration/invite",
        "GET" to "/v1/collaboration/invite?playlist=a",
        "DELETE" to "/v1/collaboration/invite?playlist=a",
        "GET" to "/v1/accounts/search",
        "GET" to "/v1/accounts/search?q=a&x=1",
        "GET" to "/v1/accounts/search?q=a/b",
        "GET" to "/v1/accounts/search?q=${"a".repeat(1801)}",
        "DELETE" to "/v1/collaboration/invites?playlist=a",
        "GET" to "/v1/invites?playlist=a",
        "POST" to "/v1/invites/accept?playlist=a",
        "GET" to "/v1/collaboration/pull?since=1&playlist=a",
        "POST" to "/v1/collaboration/push",
        "POST" to "/v1/collaboration/push?playlist=a#x",
        "GET" to "/v1/orbit",
        "PUT" to "/v1/orbits",
        "PUT" to "/v1/orbit?account=a",
        "GET" to "/v1/orbits?account=a",
        "PUT" to "/v1/listening",
        "GET" to "/v1/listening?account=a",
      ))
        assertEquals("$method $path", WaveAccountFailure.FORBIDDEN_REQUEST, failure { client.request(method, path, null) })
      assertEquals(allowed.size, service.received.size)
    }
  }

  @Test fun `a refusal of a collaborative playlist's request comes back as the service answered`() {
    FakeWaveService { Reply(404, """{"error":"no_invite"}""") }.use { service ->
      val response = signedIn(service).request("POST", "/v1/invites/accept", """{"playlistId":"p"}""")
      assertEquals(WaveResponse(404, """{"error":"no_invite"}"""), response)
      assertTrue(client().session() is WaveSessionState.SignedIn)
    }
  }

  @Test fun `JS can list the community gallery with the session, so its own Looks are left out`() {
    FakeWaveService { Reply(200, """{"looks":[],"next":null}""") }.use { service ->
      val client = signedIn(service)
      val allowed = listOf(
        "/v1/looks",
        "/v1/looks?sort=popular",
        "/v1/looks?sort=new",
        "/v1/looks?sort=popular&cursor=24",
        "/v1/looks?cursor=48",
      )
      for (path in allowed) assertEquals(path, 200, client.request("GET", path, null).status)
      assertEquals(allowed.map { "GET" to it }, service.received.map { it.method to it.path })
      assertTrue(service.received.all { it.headers["authorization"] == "Bearer fixture-session-token" })
      for (path in listOf(
        "/v1/looks?",
        "/v1/looks/",
        "/v1/looks?sort=random",
        "/v1/looks?sort=popular&cursor=x",
        "/v1/looks?cursor=1234567",
        "/v1/looks?cursor=24&sort=popular",
        "/v1/looks?sort=popular&cursor=24#x",
      ))
        assertEquals(path, WaveAccountFailure.FORBIDDEN_REQUEST, failure { client.request("GET", path, null) })
      assertEquals(WaveAccountFailure.FORBIDDEN_REQUEST, failure { client.request("GET", "/v1/looks", "{}") })
      assertEquals(allowed.size, service.received.size)
    }
  }

  @Test fun `JS can record an apply of a community Look, with a body, and nothing else of the gallery`() {
    FakeWaveService { Reply(204, "") }.use { service ->
      val client = signedIn(service)
      val body = """{"look":"5f0c1a2b3c4d5e6f708192a3b4c5d6e7"}"""
      assertEquals(204, client.request("POST", "/v1/looks/apply", body).status)
      val request = service.received.single()
      assertEquals("POST" to "/v1/looks/apply", request.method to request.path)
      assertEquals("Bearer fixture-session-token", request.headers["authorization"])
      assertEquals(body, request.body)
      for ((method, path) in listOf(
        "GET" to "/v1/looks/apply",
        "DELETE" to "/v1/looks/apply",
        "POST" to "/v1/looks/apply/",
        "POST" to "/v1/looks/apply?x=1",
        "POST" to "/v1/looks",
        "GET" to "/v1/looks",
      )) {
        assertEquals("$method $path", WaveAccountFailure.FORBIDDEN_REQUEST, failure { client.request(method, path, body) })
      }
      assertEquals(WaveAccountFailure.FORBIDDEN_REQUEST, failure { client.request("POST", "/v1/looks/apply", null) })
      assertEquals(1, service.received.size)
    }
  }

  @Test fun `JS can ask for an update pass with exactly a bodyless GET`() {
    FakeWaveService { Reply(200, """{"pass":null}""") }.use { service ->
      val client = signedIn(service)
      val path = "/v1/update-pass"
      assertEquals(WaveResponse(200, """{"pass":null}"""), client.request("GET", path, null))
      val request = service.received.single()
      assertEquals("GET" to path, request.method to request.path)
      assertEquals("Bearer fixture-session-token", request.headers["authorization"])
      for ((method, destination) in listOf(
        "POST" to path,
        "GET" to "$path/",
        "GET" to "$path?x=1",
        "GET" to "$path#x",
        "GET" to "/v1/%75pdate-pass",
        "GET" to "https://elsewhere.example$path",
      )) {
        assertEquals(WaveAccountFailure.FORBIDDEN_REQUEST, failure { client.request(method, destination, null) })
      }
      assertEquals(WaveAccountFailure.FORBIDDEN_REQUEST, failure { client.request("GET", path, "{}") })
      assertEquals(1, service.received.size)
    }
  }

  @Test fun `a pass that arrives after the session changed is discarded`() {
    FakeWaveService().use { service ->
      val client = signedIn(service)
      val replacement = WaveSessionState.SignedIn(service.url, "fixture-newer-token", anaAccount)
      service.respond = {
        WaveAccountStore(file, TestCipher.sameKey).save(replacement)
        Reply(200, """{"pass":"old-pass"}""")
      }
      assertEquals(WaveAccountFailure.SESSION_ENDED, failure { client.request("GET", "/v1/update-pass", null) })
      assertEquals(replacement, client.session())
    }
  }

  @Test fun `JS can ask the Genius routes the Lyrics view uses, and nothing else of them`() {
    FakeWaveService { Reply(200, """{"meta":{"status":200}}""") }.use { service ->
      val client = signedIn(service)
      val allowed = listOf(
        "/v1/genius/search?q=Bohemian%20Rhapsody%20Queen",
        "/v1/genius/search?q=%C3%81guas%20de%20Mar%C3%A7o%20Elis%20%26%20Tom",
        "/v1/genius/search?q=What%3F%2F%231%20%2B%20AC%2FDC!'()*",
        "/v1/genius/song?id=1063",
        "/v1/genius/referents?song=1063&page=1",
        "/v1/genius/referents?song=1063&page=20",
      )
      for (path in allowed) assertEquals(path, 200, client.request("GET", path, null).status)
      assertEquals(allowed, service.received.map { it.path })
      for ((method, path) in listOf(
        "POST" to "/v1/genius/search?q=a",
        "GET" to "/v1/genius/search?q=",
        "GET" to "/v1/genius/search?q=a&page=2",
        "GET" to "/v1/genius/search?q=a b",
        "GET" to "/v1/genius/search?q=a#x",
        "GET" to "/v1/genius/song?id=0",
        "GET" to "/v1/genius/song?id=1&text_format=html",
        "GET" to "/v1/genius/song?id=1/../../private",
        "GET" to "/v1/genius/referents?song=1&page=21",
        "GET" to "/v1/genius/referents?song=1",
        "GET" to "/v1/genius/artists?id=1",
      ))
        assertEquals("$method $path", WaveAccountFailure.FORBIDDEN_REQUEST, failure { client.request(method, path, null) })
      assertEquals(allowed.size, service.received.size)
    }
  }

  @Test fun `JS can ask the Ticketmaster routes a show check uses, and nothing else of them`() {
    FakeWaveService { Reply(200, """{"page":{"totalElements":0}}""") }.use { service ->
      val client = signedIn(service)
      val allowed = listOf(
        "/v1/shows?artist=Sigur%20R%C3%B3s&countryCode=BR",
        "/v1/shows/calendar",
        "/v1/ticketmaster/attractions?keyword=Coldplay",
        "/v1/ticketmaster/attractions?keyword=Simon%20%26%20Garfunkel",
        "/v1/ticketmaster/attractions?keyword=Bj%C3%B6rk%20AC%2FDC!'()*",
        "/v1/ticketmaster/events?attractionId=K8vZ917_XCf&countryCode=BR",
        "/v1/ticketmaster/events?attractionId=K8vZ9171o-7&countryCode=PT",
      )
      for (path in allowed) assertEquals(path, 200, client.request("GET", path, null).status)
      assertEquals(allowed, service.received.map { it.path })
      for ((method, path) in listOf(
        "POST" to "/v1/ticketmaster/events?attractionId=K1&countryCode=BR",
        "GET" to "/v1/ticketmaster/attractions?keyword=",
        "GET" to "/v1/ticketmaster/attractions?keyword=a&size=1",
        "GET" to "/v1/ticketmaster/attractions?keyword=a&apikey=x",
        "GET" to "/v1/ticketmaster/attractions?keyword=a b",
        "GET" to "/v1/ticketmaster/events?attractionId=K1",
        "GET" to "/v1/ticketmaster/events?attractionId=K1&countryCode=br",
        "GET" to "/v1/ticketmaster/events?attractionId=K1/../../private&countryCode=BR",
        "GET" to "/v1/ticketmaster/events?attractionId=K1%2F..&countryCode=BR",
        "GET" to "/v1/ticketmaster/events?countryCode=BR&attractionId=K1",
        "GET" to "/v1/ticketmaster/venues?id=1",
        "GET" to "/v1/shows?artist=A&countryCode=br",
        "GET" to "/v1/shows?artist=A&countryCode=BR&url=x",
        "POST" to "/v1/shows?artist=A&countryCode=BR",
        "POST" to "/v1/shows/calendar",
        "GET" to "/v1/shows/calendar?artist=A",
        "GET" to "/v1/shows/calendar/",
      ))
        assertEquals("$method $path", WaveAccountFailure.FORBIDDEN_REQUEST, failure { client.request(method, path, null) })
      assertEquals(WaveAccountFailure.FORBIDDEN_REQUEST, failure { client.request("GET", "/v1/shows/calendar", "{}") })
      assertEquals(allowed.size, service.received.size)
    }
  }

  @Test fun `a log upload goes as gzip bytes with the session, and nothing inflates it`() {
    FakeWaveService { Reply(204) }.use { service ->
      val gzip = byteArrayOf(0x1f, 0x8b.toByte(), 8, 0, 0xff.toByte(), 0x80.toByte())
      assertEquals(204, signedIn(service).sendLog(gzip).status)
      val sent = service.received.single()
      assertEquals("POST" to "/v1/logs", sent.method to sent.path)
      assertEquals("application/gzip", sent.headers["content-type"])
      assertEquals(null, sent.headers["content-encoding"])
      assertEquals("Bearer fixture-session-token", sent.headers["authorization"])
      assertTrue(gzip.contentEquals(sent.bytes))
    }
  }

  @Test fun `signed out, a log upload sends nothing`() {
    FakeWaveService { Reply(204) }.use { service ->
      assertEquals(WaveAccountFailure.SIGNED_OUT, failure { client().sendLog(byteArrayOf(1)) })
      assertTrue(service.received.isEmpty())
    }
  }

  @Test fun `JS can't send a log upload as a request of its own`() {
    FakeWaveService { Reply(204) }.use { service ->
      assertEquals(WaveAccountFailure.FORBIDDEN_REQUEST, failure { signedIn(service).request("POST", "/v1/logs", "{}") })
      assertTrue(service.received.isEmpty())
    }
  }

  @Test fun `a session the service ended signs the app out, says so, and sends nothing more`() {
    FakeWaveService { Reply(401, """{"error":"unauthorized"}""") }.use { service ->
      val client = signedIn(service)
      val heard = mutableListOf<WaveSessionState>()
      client.subscribe { heard.add(it) }
      assertEquals(WaveAccountFailure.SESSION_ENDED, failure { client.request("GET", "/v1/pull", null) })
      assertEquals(listOf<WaveSessionState>(WaveSessionState.Ended(anaAccount)), heard)
      assertEquals(WaveSessionState.Ended(anaAccount), client().session())
      assertEquals(WaveAccountFailure.SIGNED_OUT, failure { client.request("GET", "/v1/pull", null) })
      assertEquals(1, service.received.size)
    }
  }

  @Test fun `other refusals come back to the caller and keep the session`() {
    FakeWaveService { Reply(413, """{"error":"limit","limit":"maxSongs"}""") }.use { service ->
      val client = signedIn(service)
      assertEquals(413, client.request("POST", "/v1/push", "{}").status)
      assertTrue(client.session() is WaveSessionState.SignedIn)
    }
  }

  @Test fun `a request offline says so and keeps the session`() {
    val client = WaveAccountStore(file, TestCipher.sameKey).run {
      save(WaveSessionState.SignedIn(FakeWaveService.closedUrl(), "fixture-session-token", anaAccount))
      client()
    }
    online = false
    assertEquals(WaveAccountFailure.OFFLINE, failure { client.request("GET", "/v1/pull", null) })
    assertTrue(client.session() is WaveSessionState.SignedIn)
  }

  @Test fun `signing out ends the session on the service and forgets it`() {
    FakeWaveService { Reply(204) }.use { service ->
      val client = signedIn(service)
      val heard = mutableListOf<WaveSessionState>()
      client.subscribe { heard.add(it) }
      assertEquals(WaveSessionState.SignedOut, client.signOut())
      val request = service.received.single()
      assertEquals("DELETE" to "/v1/session", request.method to request.path)
      assertEquals("Bearer fixture-session-token", request.headers["authorization"])
      assertEquals(WaveSessionState.SignedOut, client().session())
      assertEquals(listOf<WaveSessionState>(WaveSessionState.SignedOut), heard)
      assertFalse(file.exists())
    }
  }

  @Test fun `signing out offline still forgets the session on the phone`() {
    WaveAccountStore(file, TestCipher.sameKey).save(WaveSessionState.SignedIn(FakeWaveService.closedUrl(), "fixture-session-token", anaAccount))
    online = false
    assertEquals(WaveSessionState.SignedOut, client().signOut())
    assertFalse(file.exists())
  }

  @Test fun `signing out of an ended session sends nothing`() {
    FakeWaveService().use { service ->
      WaveAccountStore(file, TestCipher.sameKey).save(WaveSessionState.Ended(anaAccount))
      assertEquals(WaveSessionState.SignedOut, client().signOut())
      assertTrue(service.received.isEmpty())
    }
  }

  @Test fun `deleting the account asks the service and signs out`() {
    FakeWaveService { Reply(204) }.use { service ->
      assertEquals(WaveSessionState.SignedOut, signedIn(service).deleteAccount(ana))
      val request = service.received.single()
      assertEquals("DELETE" to "/v1/account", request.method to request.path)
      assertEquals("Bearer fixture-session-token", request.headers["authorization"])
      assertEquals("""{"idToken":"fixture-id-token"}""", request.body)
      assertEquals(WaveSessionState.SignedOut, client().session())
    }
  }

  @Test fun `a delete Google's sign-in didn't confirm keeps the account and the session`() {
    for (error in listOf("invalid_id_token", "id_token_required"))
      FakeWaveService { Reply(401, """{"error":"$error"}""") }.use { service ->
        val client = signedIn(service)
        val heard = mutableListOf<WaveSessionState>()
        client.subscribe { heard.add(it) }
        assertEquals(error, WaveAccountFailure.GOOGLE_NOT_CONFIRMED, failure { client.deleteAccount(ana) })
        assertTrue(error, client().session() is WaveSessionState.SignedIn)
        assertTrue(error, heard.isEmpty())
      }
  }

  @Test fun `signing out on all phones asks the service and signs this one out`() {
    FakeWaveService { Reply(204) }.use { service ->
      val client = signedIn(service)
      val heard = mutableListOf<WaveSessionState>()
      client.subscribe { heard.add(it) }
      assertEquals(WaveSessionState.SignedOut, client.signOutEverywhere())
      val request = service.received.single()
      assertEquals("DELETE" to "/v1/sessions", request.method to request.path)
      assertEquals("Bearer fixture-session-token", request.headers["authorization"])
      assertEquals(WaveSessionState.SignedOut, client().session())
      assertEquals(listOf<WaveSessionState>(WaveSessionState.SignedOut), heard)
    }
  }

  @Test fun `signing out on all phones offline or refused keeps the session`() {
    WaveAccountStore(file, TestCipher.sameKey).save(WaveSessionState.SignedIn(FakeWaveService.closedUrl(), "fixture-session-token", anaAccount))
    online = false
    assertEquals(WaveAccountFailure.OFFLINE, failure { client().signOutEverywhere() })
    assertTrue(client().session() is WaveSessionState.SignedIn)
    online = true
    FakeWaveService { Reply(500, """{"error":"internal"}""") }.use { service ->
      assertEquals(WaveAccountFailure.UNREACHABLE, failure { signedIn(service).signOutEverywhere() })
      assertTrue(client().session() is WaveSessionState.SignedIn)
    }
  }

  @Test fun `signing out on all phones with a session the service already ended shows it ended`() {
    FakeWaveService { Reply(401, """{"error":"unauthorized"}""") }.use { service ->
      assertEquals(WaveSessionState.Ended(anaAccount), signedIn(service).signOutEverywhere())
    }
  }

  @Test fun `deleting offline keeps the account and the session`() {
    WaveAccountStore(file, TestCipher.sameKey).save(WaveSessionState.SignedIn(FakeWaveService.closedUrl(), "fixture-session-token", anaAccount))
    online = false
    assertEquals(WaveAccountFailure.OFFLINE, failure { client().deleteAccount(ana) })
    assertTrue(client().session() is WaveSessionState.SignedIn)
  }

  @Test fun `deleting with a session the service already ended shows it ended`() {
    FakeWaveService { Reply(401, """{"error":"unauthorized"}""") }.use { service ->
      assertEquals(WaveSessionState.Ended(anaAccount), signedIn(service).deleteAccount(ana))
    }
  }

  @Test fun `a 401 for a session signed out meanwhile doesn't end the new one`() {
    FakeWaveService().use { service ->
      val client = signedIn(service)
      service.respond = {
        // While this request is out, the phone signs out and in again.
        WaveAccountStore(file, TestCipher.sameKey).save(WaveSessionState.SignedIn(service.url, "fixture-newer-token", anaAccount))
        Reply(401, """{"error":"unauthorized"}""")
      }
      assertEquals(WaveAccountFailure.SESSION_ENDED, failure { client.request("GET", "/v1/pull", null) })
      assertEquals(WaveSessionState.SignedIn(service.url, "fixture-newer-token", anaAccount), client().session())
    }
  }
}
