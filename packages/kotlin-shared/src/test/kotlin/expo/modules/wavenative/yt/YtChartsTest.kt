package expo.modules.wavenative.yt

import expo.modules.wavenative.Fixtures
import kotlinx.serialization.json.Json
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
  fun theWeeklyGlobalMusicVideosChartReadsAsAPlaylistInOrder() {
    val chart = chart("chart-top-music-videos-global.json")
    assertEquals("Top 100 Music Videos Global", chart.title)
    assertEquals(listOf("Ddm7VUgw5Vw", "fcnDmrtj6Sk", "F2m4HPLvj-4"), chart.songs.map { it.videoId })
    assertEquals(listOf("Shakira", "Burna Boy"), chart.songs[1].artists)
    assertEquals("MUSIC_VIDEO_TYPE_PODCAST_EPISODE", chart.songs[2].videoType)
  }
}
