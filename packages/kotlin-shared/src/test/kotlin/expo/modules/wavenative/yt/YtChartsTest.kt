package expo.modules.wavenative.yt

import expo.modules.wavenative.Fixtures
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Spike #2424, from real signed-out WEB_REMIX answers (2026-12-19):
 * - `charts-global-signed-out.json`: `browse` of `FEmusic_charts` with
 *   [YtCharts.browseFields] for Global, trimmed to two countries of the
 *   picker and three top artists.
 * - `chart-top-songs-global.json`: `browse` of `VL` + [YtCharts.TOP_SONGS_GLOBAL],
 *   trimmed to rows 1, 2, 49 (an audio track with its album) and 88 (greyed
 *   out), without the rows' menus.
 * - `chart-top-music-videos-global.json`: `browse` of `VL` +
 *   [YtCharts.TOP_MUSIC_VIDEOS_GLOBAL], trimmed to rows 1, 2 and 37 (tagged
 *   as a podcast episode), without the rows' menus.
 */
class YtChartsTest {
  private fun body(name: String) = Fixtures.file("yt/$name").readText()

  private fun chart(name: String) = YtPlaylistParser.playlist(body(name)) ?: error("$name didn't parse")

  @Test
  fun asksTheChartsPageForACountryThroughThePickersFormData() {
    assertEquals(
      Json.parseToJsonElement("""{"browseId":"FEmusic_charts","formData":{"selectedValues":["ZZ"]}}"""),
      YtCharts.browseFields(YtCharts.GLOBAL),
    )
  }

  @Test
  fun theGlobalChartsPageLinksTheVideoChartsButNotTheSongsChart() {
    val page = body("charts-global-signed-out.json")
    assertTrue(page.contains("Select a country - Global selected"))
    assertTrue(page.contains("\"VL${YtCharts.TOP_MUSIC_VIDEOS_GLOBAL}\""))
    assertFalse(page.contains(YtCharts.TOP_SONGS_GLOBAL))
  }

  @Test
  fun theWeeklyGlobalSongsChartReadsAsAPlaylistInOrder() {
    val chart = chart("chart-top-songs-global.json")
    assertEquals("Top 100 Songs Global", chart.title)
    assertEquals(listOf("Ddm7VUgw5Vw", "aAkMkVFwAoo", "Z0ajuTaHBtM"), chart.songs.map { it.videoId })
    val first = chart.songs[0]
    assertEquals("Dilruba Dilnasheen", first.title)
    assertEquals(listOf("Rito Riba"), first.artists)
    assertNull(first.album)
    assertEquals(178_000L, first.durationMs)
    assertEquals("MUSIC_VIDEO_TYPE_OMV", first.videoType)
    val track = chart.songs[2]
    assertEquals("The Best Of Bobby Helms", track.album)
    assertEquals("MUSIC_VIDEO_TYPE_ATV", track.videoType)
    assertNull(chart.continuation)
  }

  @Test
  fun theGlobalSongsChartReadsWithEachRowsPlaceAndLeavesTheGreyedRowOut() {
    val chart = YtCharts.chart(body("chart-top-songs-global.json")) ?: error("didn't parse")
    assertEquals(listOf(1, 2, 3), chart.map { it.position })
    assertEquals(listOf("Ddm7VUgw5Vw", "aAkMkVFwAoo", "Z0ajuTaHBtM"), chart.map { it.song.videoId })
    assertEquals("Dilruba Dilnasheen", chart[0].song.title)
  }

  @Test
  fun aGreyedRowInTheMiddleKeepsItsPlaceSoTheRowsAfterItKeepTheirs() {
    // The fixture's rows are 1, 2, 3 and a greyed one: move the greyed one to second place.
    val page = Json.parseToJsonElement(body("chart-top-songs-global.json")).jsonObject
    val shelfPath = listOf("contents", "twoColumnBrowseResultsRenderer", "secondaryContents", "sectionListRenderer")
    val sections = shelfPath.fold(page as JsonElement) { element, key -> element.jsonObject.getValue(key) }
      .jsonObject.getValue("contents").jsonArray
    val shelf = sections.first { "musicPlaylistShelfRenderer" in it.jsonObject }
      .jsonObject.getValue("musicPlaylistShelfRenderer").jsonObject
    val rows = shelf.getValue("contents").jsonArray
    val moved = JsonArray(listOf(rows[0], rows[3], rows[1], rows[2]) + rows.drop(4))
    val body = page.toString().replace(rows.toString(), moved.toString())
    val chart = YtCharts.chart(body) ?: error("didn't parse")
    assertEquals(listOf(1 to "Ddm7VUgw5Vw", 3 to "aAkMkVFwAoo", 4 to "Z0ajuTaHBtM"), chart.map { it.position to it.song.videoId })
  }

  @Test
  fun aPageThatIsntAPlaylistIsNoChart() {
    assertNull(YtCharts.chart(body("charts-global-signed-out.json")))
    assertNull(YtCharts.chart("{}"))
  }

  @Test
  fun globalTopTriesTheSongsChartThenTheMusicVideosChart() {
    assertEquals(listOf(YtCharts.TOP_SONGS_GLOBAL, YtCharts.TOP_MUSIC_VIDEOS_GLOBAL), YtCharts.GLOBAL_TOP)
    assertEquals(
      mapOf("position" to 2, "song" to chart("chart-top-music-videos-global.json").songs[1].toMap()),
      YtCharts.chart(body("chart-top-music-videos-global.json"))!![1].toMap(),
    )
  }

  @Test
  fun theWeeklyGlobalMusicVideosChartReadsAsAPlaylistInOrder() {
    val chart = chart("chart-top-music-videos-global.json")
    assertEquals("Top 100 Music Videos Global", chart.title)
    assertEquals(listOf("Ddm7VUgw5Vw", "fcnDmrtj6Sk", "F2m4HPLvj-4"), chart.songs.map { it.videoId })
    assertEquals(listOf("Shakira", "Burna Boy"), chart.songs[1].artists)
    assertEquals("MUSIC_VIDEO_TYPE_PODCAST_EPISODE", chart.songs[2].videoType)
  }
}
