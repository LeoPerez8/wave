package expo.modules.wavenative.party

import java.util.Collections
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import org.junit.Assert.*
import org.junit.Test

class PartyCoversTest {
  private val addresses = mutableMapOf("online" to "https://online", "bare" to "https://bare")
  private val reads = Collections.synchronizedList(mutableListOf<String>())

  private fun covers(
    cacheBytes: Int = 1000,
    download: (String) -> ByteArray? = { if (it == "https://bare") null else "net".toByteArray() },
  ) = PartyCovers(
    files = mapOf("local" to "/art", "broken" to "/broken", "other" to "/other"),
    address = addresses::get,
    read = { reads += it; if (it == "/broken") error("gone") else "disk".toByteArray() },
    download = { reads += it; download(it) },
    cacheBytes = cacheBytes,
  ).also { it.mayDownload = true }

  @Test fun aBatchBringsBothSourcesAndNamesTheOnesToAskForAgain() {
    covers().use { covers ->
      assertEquals(
        """{"covers":{"local":"ZGlzaw==","online":"bmV0"},"later":["broken","bare"],"held":[]}""",
        covers.answer(listOf("local", "broken", "online", "bare", "foreign", "/art")),
      )
      assertEquals(setOf("/art", "/broken", "https://online", "https://bare"), reads.toSet())
      reads.clear()
      covers.answer(listOf("local", "online"))
      assertTrue("Both come from the cache", reads.isEmpty())
    }
  }

  @Test fun theOwnersMobileDataChoiceStopsDownloadsButNotLibraryCovers() {
    covers().use { covers ->
      covers.mayDownload = false
      assertEquals(
        "Only the Library's failure is worth trying again",
        """{"covers":{"local":"ZGlzaw=="},"later":["broken"],"held":["online"]}""",
        covers.answer(listOf("local", "broken", "online")),
      )
      assertEquals(listOf("/art", "/broken"), reads)
      covers.mayDownload = true
      assertEquals("""{"covers":{"online":"bmV0"},"later":[],"held":[]}""", covers.answer(listOf("online")))
    }
  }

  @Test fun aSlowImageServerHoldsNeitherTheAnswerNorASecondDownload() {
    val release = CountDownLatch(1)
    covers { release.await(10, TimeUnit.SECONDS); "net".toByteArray() }.use { covers ->
      val started = System.nanoTime()
      assertEquals("""{"covers":{"local":"ZGlzaw=="},"later":["online"],"held":[]}""", covers.answer(listOf("online", "local")))
      assertTrue(System.nanoTime() - started < 5_000_000_000L)
      release.countDown()
      assertEquals("""{"covers":{"online":"bmV0"},"later":[],"held":[]}""", covers.answer(listOf("online")))
      assertEquals(1, reads.count { it == "https://online" })
    }
  }

  @Test fun turningYouTubeMusicOffWithdrawsACachedCover() {
    covers().use { covers ->
      covers.answer(listOf("online"))
      addresses.clear()
      assertEquals("""{"covers":{},"later":[],"held":[]}""", covers.answer(listOf("online")))
    }
  }

  @Test fun thePlayingSongsIdLastsAsLongAsItPlaysAndGetsOnlyItsCover() {
    val covers = covers()
    val nothing = """{"covers":{},"later":[],"held":[]}"""
    val first = covers.playing("1", "https://playing")!!
    assertTrue(first.matches(Regex("[A-Za-z0-9_-]{22}")))
    assertEquals("""{"covers":{"$first":"bmV0"},"later":[],"held":[]}""", covers.answer(listOf(first)))
    assertEquals("A queue edit keeps it", first, covers.playing("1", "https://playing"))
    val second = covers.playing("2", "/filtered")!!
    assertNotEquals(first, second)
    assertEquals(nothing, covers.answer(listOf(first)))
    covers.mayDownload = false
    assertEquals("""{"covers":{"$second":"ZGlzaw=="},"later":[],"held":[]}""", covers.answer(listOf(second)))
    assertNotEquals("The same song again is another play", second, covers.playing("3", "/filtered"))
    assertNull("A song the party offers has its own id", covers.playing("4", null))
    assertEquals(nothing, covers.answer(listOf(second)))
    val last = covers.playing("5", "/filtered")!!
    covers.close()
    assertEquals(nothing, covers.answer(listOf(last)))
    assertNull(covers.playing("6", "/filtered"))
  }

  @Test fun theCacheIsBoundedAndTheEndDropsItAndFreesWhoWaits() {
    val small = covers(cacheBytes = 7)
    small.answer(listOf("local", "other"))
    reads.clear()
    small.answer(listOf("other"))
    assertTrue(reads.isEmpty())
    small.answer(listOf("local"))
    assertEquals(listOf("/art"), reads)
    small.close()
    reads.clear()
    small.answer(listOf("local"))
    assertEquals("Nothing is kept after the end", listOf("/art"), reads)

    val downloading = CountDownLatch(1)
    val covers = covers { downloading.countDown(); Thread.sleep(10_000); null }
    var answer = ""
    val guest = thread { answer = covers.answer(listOf("online")) }
    assertTrue(downloading.await(5, TimeUnit.SECONDS))
    covers.close()
    guest.join(5000)
    assertEquals("""{"covers":{},"later":["online"],"held":[]}""", answer)
  }
}
