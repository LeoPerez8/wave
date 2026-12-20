package expo.modules.wavenative.yt

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/**
 * YouTube Music's Global charts (spike #2424). Each chart is a plain playlist
 * of YouTube Charts, ranked weekly, 100 rows on one page, read signed out by
 * [YtPages.playlist] (innertubex's `browse` of `VL<id>`).
 *
 * The charts page (`FEmusic_charts`) links only the video charts and top
 * artists, for the network's country unless the request carries the page's
 * country picker as `formData` ([browseFields]). innertubex's `browse` sends
 * only `browseId`, `params` and `continuation`, so asking that page for
 * Global needs a request of Wave's own. The songs chart isn't linked from it
 * at all, so Wave asks for the chart's playlist directly.
 */
object YtCharts {
  /** "Top 100 Songs Global": this week's most popular songs on YouTube. */
  const val TOP_SONGS_GLOBAL = "PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i"

  /** "Top 100 Music Videos Global": this week's most popular music videos (the fallback). */
  const val TOP_MUSIC_VIDEOS_GLOBAL = "PL4fGSI1pDJn5kI81J1fYWK5eZRl1zJ5kM"

  /** The charts page's country picker value for Global. */
  const val GLOBAL = "ZZ"

  /**
   * The global charts Made for you's Global top reads, in the order it tries
   * them: the songs chart, then the music-videos chart if the songs chart's
   * id stops answering.
   */
  val GLOBAL_TOP = listOf(TOP_SONGS_GLOBAL, TOP_MUSIC_VIDEOS_GLOBAL)

  /**
   * The chart on the playlist page [body] in its order, each row with its
   * place (1 is the top). A row that can't be played (greyed out) is left
   * out but keeps its place, so the rows after it keep theirs. Null when
   * [body] isn't a playlist page.
   */
  fun chart(body: String): List<YtChartEntry>? =
    YtPlaylistParser.firstPageRows(body)?.mapIndexedNotNull { index, song ->
      song?.let { YtChartEntry(position = index + 1, song = it) }
    }

  /** The charts page `browse` request's fields, beside `context`, for [country]. */
  fun browseFields(country: String): JsonObject = buildJsonObject {
    put("browseId", "FEmusic_charts")
    putJsonObject("formData") { putJsonArray("selectedValues") { add(country) } }
  }
}

/** One row of a chart: its place (1 is the top) and its song. */
data class YtChartEntry(val position: Int, val song: YtSong) {
  fun toMap(): Map<String, Any?> = mapOf("position" to position, "song" to song.toMap())
}
