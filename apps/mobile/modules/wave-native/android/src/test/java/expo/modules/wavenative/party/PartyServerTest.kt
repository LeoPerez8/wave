package expo.modules.wavenative.party

import java.net.InetAddress
import java.net.Socket
import org.junit.Assert.*
import org.junit.Test

class PartyServerTest {
  private val address = InetAddress.getByName("127.0.0.1")
  private fun covers(source: (String) -> String? = { null }) =
    PartyCovers(emptyMap(), source, read = { null }, download = { null })

  @Test fun queueSnapshotIsReadOnceUntilItsTimelineOrPositionChanges() {
    val cursor = PartyQueueCursor()
    val timeline = Any()
    assertTrue(cursor.changed(timeline, 2))
    assertFalse(cursor.changed(timeline, 2))
    assertTrue(cursor.changed(timeline, 3))
    assertTrue(cursor.changed(Any(), 3))
  }

  @Test fun aFailedCursorNeverBecomesPlayingOrRecentlyPlayed() {
    val audio = PartyPlayback()
    audio.observe("bad", "song", isPlaying = false, finished = false, now = 10L)
    assertNull(audio.playing)
    audio.observe("bad", "song", isPlaying = false, finished = true, now = 11L)
    audio.observe("next", "other", isPlaying = false, finished = false, now = 12L)
    assertNull(audio.playing)
    assertTrue(audio.played.isEmpty())
    // Playback evidence can arrive for the very same cursor, then pause and resume.
    audio.observe("next", "other", isPlaying = true, finished = false, now = 13L)
    assertEquals("next", audio.playing)
    audio.observe("next", "other", isPlaying = false, finished = false, now = 14L)
    assertTrue(audio.played.isEmpty())
    audio.observe("last", "third", isPlaying = false, finished = false, now = 15L)
    assertNull(audio.playing)
    assertEquals(mapOf("other" to 15L), audio.played)
    audio.observe("last", "third", isPlaying = false, finished = false, now = 1_800_015L)
    assertTrue(audio.played.isEmpty())
  }

  @Test fun onlineSearchHasItsOwnAllowanceAndOnlyReturnsPublicSongFields() {
    var now = 0L
    var searches = 0
    val inbox = PartyInbox(setOf("local"), { now }) { post ->
      if (post.query == null) """{"request":"accepted"}""" else {
        searches++
        assertEquals("samba",post.query)
        """{"songs":[{"id":"opaque","trackId":"yt:secret","title":"Song","credit":"Artist","album":"Record","durationMs":120000,"cover":"https://private"}]}"""
      }
    }
    PartyServer(PartyLan(address, 24), "page", "[]", "expired", covers(), inbox).use { party ->
      fun post(route: String, data: String, who: String = "a") = Socket(address, party.port).use { client ->
        val body = """{"guest":"${who.repeat(32)}",$data}""".toByteArray()
        val head = "POST /f/${party.code}/$route HTTP/1.1\r\nHost: 127.0.0.1:${party.port}\r\nContent-Length: ${body.size}\r\n\r\n"
        client.getOutputStream().write(head.toByteArray() + body)
        client.getInputStream().bufferedReader().readText()
      }
      val query = """"query":" samba """"
      assertTrue(post("search",query).contains("unavailable"))
      assertEquals(0, searches)
      party.publish("""{"waiting":[],"byGuest":{},"yt":true}""")
      assertTrue(post("search",""""query":" """").contains("400 Bad Request"))
      val first = post("search",query)
      assertTrue(first.contains("opaque"))
      assertFalse(first.contains("secret"))
      assertFalse(first.contains("private"))
      assertEquals("https://private", inbox.cover("opaque"))
      assertNull(inbox.cover("yt:secret"))
      assertTrue(post("request",""""id":"opaque"""").contains("accepted"))
      assertTrue(post("search",query).contains("unavailable"))
      val known = inbox.generation
      assertTrue(post("search",query,"b").contains("opaque"))
      assertEquals("An unchanged result does not invalidate the queue", known, inbox.generation)
      repeat(19) { now += 3000; assertTrue(post("search",query).contains("opaque")) }
      assertEquals(21,searches)
      now += 2999
      assertTrue(post("search",query).contains("unavailable"))
      assertTrue(post("request",""""id":"local"""").contains("accepted"))
      now++
      assertTrue(post("search",query).contains("opaque"))
      party.publish("""{"waiting":[],"byGuest":{},"yt":false}""")
      assertTrue(post("request",""""id":"opaque"""","c").contains("400 Bad Request"))
      assertNull(inbox.cover("opaque"))
    }
  }

  @Test fun requestChecksTheCatalogueByteLimitAndEachBrowserCooldown() {
    var now = 0L
    val received = mutableListOf<GuestPost>()
    val inbox = PartyInbox(setOf("opaque"), { now }) { post ->
      received.add(post)
      """{"request":"a"}"""
    }
    PartyServer(PartyLan(address, 24), "page", "[]", "expired", covers(), inbox).use { party ->
      fun post(id: String = "opaque", guest: String = "b", padding: Int = 0): String =
        Socket(address, party.port).use { client ->
          val body = ("""{"id":"$id","guest":"${guest.repeat(32)}","name":"Ca\u202eio"}""" + " ".repeat(padding)).toByteArray()
          val head = "POST /f/${party.code}/request HTTP/1.1\r\nHost: 127.0.0.1:${party.port}\r\nContent-Length: ${body.size}\r\n\r\n"
          client.getOutputStream().write(head.toByteArray() + body)
          client.getInputStream().bufferedReader().readText()
        }
      assertTrue(post("foreign").startsWith("HTTP/1.1 400"))
      assertTrue(post(padding = 1024).startsWith("HTTP/1.1 400"))
      assertTrue(post().contains("request"))
      assertEquals("Caio", received.single().name)
      now = 4999
      assertTrue(post().startsWith("HTTP/1.1 429"))
      assertTrue(post(guest = "c").startsWith("HTTP/1.1 200"))
      now++
      assertTrue(post().startsWith("HTTP/1.1 200"))
      assertEquals(3, received.size)
    }
  }

  @Test fun subnetIsBoundToTheInterfacePrefix() {
    val lan = PartyLan(address, 25)
    assertTrue(lan.contains(InetAddress.getByName("127.0.0.126")))
    assertFalse(lan.contains(InetAddress.getByName("127.0.0.128")))
    assertFalse(lan.contains(InetAddress.getByName("::1")))
    assertThrows(IllegalArgumentException::class.java) { PartyLan(InetAddress.getByName("0.0.0.0"), 24) }
  }

  @Test fun addressAllowanceAndConnectionLimitAreIndependent() {
    val gate = PartyGate()
    repeat(20) { assertTrue(gate.enter(address, 0L)) }
    assertFalse(gate.enter(address, 0L))
    repeat(20) { gate.leave() }
    repeat(40) { assertTrue(gate.enter(address, 1L)); gate.leave() }
    assertFalse(gate.enter(address, 2L))
    assertTrue(gate.enter(InetAddress.getByName("127.0.0.2"), 2L))
    assertTrue(gate.enter(address, 60000L))
  }

  @Test fun guestsHearWhenThePhoneMayDownloadCovers() {
    val covers = covers()
    PartyServer(PartyLan(address, 24), "page", "[]", "expired", covers).use { party ->
      fun state(since: Long) = Socket(address, party.port).use { client ->
        client.soTimeout = 3000
        client.getOutputStream().write("GET /f/${party.code}/state?since=$since HTTP/1.1\r\nHost: 127.0.0.1:${party.port}\r\n\r\n".toByteArray())
        client.getInputStream().readBytes().toString(Charsets.ISO_8859_1)
      }
      assertTrue(state(-1).contains(""""covers":false"""))
      party.publish("""{"waiting":[],"byGuest":{},"covers":true}""")
      assertTrue(covers.mayDownload)
      assertTrue("The revision moves, so a guest waiting on it is told", state(0).contains(""""covers":true"""))
      party.publish("""{"waiting":[],"byGuest":{},"covers":false}""")
      assertFalse(covers.mayDownload)
      assertTrue(state(1).contains(""""covers":false"""))
    }
  }

  @Test fun unknownRoutesAndWrongHostsDoNotRevealTheParty() {
    PartyServer(PartyLan(address, 24), "page", "[]", "expired", covers()).use { party ->
      val host = "127.0.0.1:${party.port}"
      val base = "/f/${party.code}"
      fun get(path: String, authority: String = host, headers: String = "") =
        Socket(address, party.port).use { client ->
          client.soTimeout = 3000
          client.getOutputStream().write("GET $path HTTP/1.1\r\nHost: $authority\r\n$headers\r\n".toByteArray())
          client.getInputStream().readBytes().toString(Charsets.ISO_8859_1)
        }
      assertEquals(22, party.code.length)
      val missing = get("/f/other")
      assertTrue(missing.startsWith("HTTP/1.1 404"))
      assertTrue(missing.endsWith("expired"))
      assertFalse(missing.contains(party.code))
      assertEquals(missing, get("/"))
      assertEquals(missing, get("$base/unknown"))
      assertEquals(missing, get(base, "example.invalid"))
      assertEquals(missing, get(base, headers = "Host: $host\r\n"))
      assertEquals(missing, get(base, headers = "Content-Length: 1025\r\n"))
      assertTrue(get(base).contains("Content-Encoding: gzip"))
      assertTrue(get("$base/catalogue").contains("Content-Encoding: gzip"))
      party.update("{\"title\":\"Now\"}")
      assertTrue(get("$base/state").contains("Now"))
      val guest = "a".repeat(32)
      val header = "X-Wave-Guest: $guest\r\n"
        party.publish("""{"waiting":[],"byGuest":{},"queued":{"opaque":105}}""")
        assertTrue(get("$base/state").contains(""""opaque":105"""))
      party.publish("""{"waiting":["song"],"byGuest":{"$guest":{"mine":{"status":"queued"}},"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb":{"other":{"status":"missed"}}}}""")
      val anonymous = get("$base/state")
        assertTrue(anonymous.contains(""""opaque":105"""))
      assertTrue(anonymous.contains("song"))
      assertFalse(anonymous.contains("mine"))
      val mine = get("$base/state", headers = header)
      assertTrue(mine.contains("mine"))
      assertFalse(mine.contains("other"))
      assertFalse(mine.contains(guest))
      party.end()
      val final = get("$base/state", headers = header)
      assertTrue(final.contains("queued"))
        assertFalse(final.contains("opaque"))
      assertFalse(final.contains("song"))
      assertFalse(final.contains("other"))
      assertTrue(get("$base/state").contains("ended"))
      assertEquals(missing, get("/f/other"))
    }
  }

  @Test fun coversAreAnsweredInWellFormedBatchesUntilThePartyEnds() {
    val asked = mutableListOf<String>()
    var during = {}
    PartyServer(PartyLan(address, 24), "page", "[]", "expired", covers { asked += it; during(); null }).use { party ->
      fun get(path: String) = Socket(address, party.port).use { client ->
        client.soTimeout = 3000
        client.getOutputStream().write("GET $path HTTP/1.1\r\nHost: 127.0.0.1:${party.port}\r\n\r\n".toByteArray())
        client.getInputStream().readBytes().toString(Charsets.ISO_8859_1)
      }
      val covers = "/f/${party.code}/covers"
      val missing = get("/f/other")
      val batch = List(24) { "song_-$it" }
      assertTrue(get("$covers?ids=${batch.joinToString(",")}").endsWith("""{"covers":{},"later":[],"held":[]}"""))
      get("$covers?ids=a,a")
      assertEquals(batch + "a", asked)
      for (bad in listOf(
        covers, "$covers?ids=", "$covers?ids=a,,b", "$covers?ids=../a", "$covers?ids=${"a".repeat(65)}",
        "$covers?ids=${batch.joinToString(",")},one", "$covers/a", "/f/${party.code}/cover/a", "/f/other/covers?ids=a",
      )) assertEquals(bad, missing, get(bad))
      assertEquals(25, asked.size)
      during = party::end
      assertEquals("The party ended while the covers were read", missing, get("$covers?ids=a"))
      assertEquals(missing, get("$covers?ids=a"))
      assertEquals(26, asked.size)
    }
  }
}
