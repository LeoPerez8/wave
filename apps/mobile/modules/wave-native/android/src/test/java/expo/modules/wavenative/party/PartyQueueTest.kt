package expo.modules.wavenative.party

import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Timeline
import expo.modules.wavenative.player.PlayerMediaItems
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class PartyQueueTest {
  private fun song(entry: String, path: String, artwork: String?) =
    PlayerMediaItems.build(entry, path, "Song $entry", "Artist", null, artwork)

  private val songs = listOf(
    song("1", "yt:abcdefghijk", "https://lh3.googleusercontent.com/private=w60-h60"),
    song("2", "/music/filtered.mp3", "/art/filtered.jpg"),
    song("3", "/music/offered.mp3", "/art/offered.jpg"),
    song("4", "yt:bcdefghijkl", "https://i.scdn.co/image/private"),
  )

  @Test fun aPlayingSongThePartyDoesNotOfferGetsAnIdForItsCoverAlone() {
    var requests = 0
    val inbox = PartyInbox(setOf("offered"), { 0L }) { requests++; "{}" }
    val covers = PartyCovers(emptyMap(), inbox::cover, { it.toByteArray() }, { it.toByteArray() })
    covers.mayDownload = true
    val queue = PartyQueue(mapOf("/music/offered.mp3" to "offered"), inbox, covers)
    var state = ""
    fun play(index: Int): JSONObject {
      queue.update(Songs(songs), index, audible = true, finished = false) { state = it }
      assertFalse(state, listOf("googleusercontent", "scdn", "abcdefghijk", "/art", "/music").any { it in state })
      return JSONObject(state).getJSONObject("playing")
    }
    fun answered(id: String) = JSONObject(covers.answer(listOf(id))).getJSONObject("covers").has(id)

    val stream = play(0)
    assertFalse(stream.has("id"))
    val first = stream.getString("cover")
    assertTrue(answered(first))
    val request = """{"id":"$first","guest":"${"a".repeat(32)}"}""".toByteArray()
    assertEquals("400 Bad Request", inbox.submit(request).status)
    assertEquals(0, requests)
    assertEquals("A queue edit keeps it", first, play(0).getString("cover"))

    val filtered = play(1)
    assertFalse(filtered.has("id"))
    assertNotEquals(first, filtered.getString("cover"))
    assertTrue(answered(filtered.getString("cover")))
    assertFalse(answered(first))

    val offered = play(2)
    assertEquals("offered", offered.getString("id"))
    assertFalse(offered.has("cover"))
    assertFalse(answered(filtered.getString("cover")))

    assertFalse("Only YouTube Music's image hosts are asked", play(3).has("cover"))
  }

  private class Songs(private val items: List<MediaItem>) : Timeline() {
    override fun getWindowCount() = items.size

    override fun getWindow(windowIndex: Int, window: Window, defaultPositionProjectionUs: Long): Window =
      window.set(
        windowIndex, items[windowIndex], null, C.TIME_UNSET, C.TIME_UNSET, C.TIME_UNSET,
        true, false, null, 0, C.TIME_UNSET, windowIndex, windowIndex, 0,
      )

    override fun getPeriodCount() = items.size

    override fun getPeriod(periodIndex: Int, period: Period, setIds: Boolean): Period =
      period.set(periodIndex, periodIndex, periodIndex, C.TIME_UNSET, 0)

    override fun getIndexOfPeriod(uid: Any): Int = (uid as? Int)?.takeIf { it in items.indices } ?: C.INDEX_UNSET

    override fun getUidOfPeriod(periodIndex: Int): Any = periodIndex
  }
}
