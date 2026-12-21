package expo.modules.wavenative.party

import java.net.InetAddress
import java.net.Socket
import org.junit.Assert.*
import org.junit.Test

class PartyServerTest {
  private val address = InetAddress.getByName("127.0.0.1")

  @Test fun queueSnapshotIsReadOnceUntilItsTimelineOrPositionChanges() {
    val cursor = PartyQueueCursor()
    val timeline = Any()
    assertTrue(cursor.changed(timeline, 2))
    assertFalse(cursor.changed(timeline, 2))
    assertTrue(cursor.changed(timeline, 3))
    assertTrue(cursor.changed(Any(), 3))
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

  @Test fun unknownRoutesAndWrongHostsDoNotRevealTheParty() {
    PartyServer(PartyLan(address, 24), "page", "[]", "expired", { null }).use { party ->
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
      party.end()
      assertTrue(get("$base/state").contains("ended"))
      assertEquals(missing, get("/f/other"))
    }
  }
}
