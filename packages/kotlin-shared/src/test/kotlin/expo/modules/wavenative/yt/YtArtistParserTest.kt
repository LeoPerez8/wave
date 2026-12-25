package expo.modules.wavenative.yt

import expo.modules.wavenative.Fixtures
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Real WEB_REMIX Artists searches and artist pages, trimmed of tracking noise (`fixtures/yt`). */
class YtArtistParserTest {
  private fun body(name: String) = Fixtures.file("yt/$name").readText()

  @Test
  fun readsEveryArtistOfAnArtistsSearch() {
    val artists = YtArtistParser.artists(body("search-artists.json"))
    assertEquals(7, artists.size)
    assertEquals(
      YtArtistCandidate(
        name = "Daft Punk",
        browseId = "UCRr1xG_2WIDs18a6cIiCxeA",
        audience = 75_100_000L,
        artworkUrl = "https://lh3.googleusercontent.com/qLhu6Py_4_xoBsoubKQsXlhOQGqU9YU1ZRAbFusF0LlrPkXbbpu7bEh-k_ZtE4JwLgubvucAQqcK1hRk=w120-h120-p-l90-rj",
      ),
      artists.first(),
    )
    assertEquals("Daft Punk's Karaoke Band", artists[4].name)
    assertEquals("UCeMvmMQswZlx62mKYeJJ4oA", artists[4].browseId)
    assertEquals(3L, artists[4].audience)
  }

  @Test
  fun namesakesComeWithHowFollowedEachIs() {
    val nirvanas = YtArtistParser.artists(body("search-artists-namesakes.json")).filter { it.name == "Nirvana" }
    assertEquals(
      listOf(55_500_000L, 2_400L, 16L, 10L, 2L),
      nirvanas.map { it.audience },
    )
    assertTrue(nirvanas.all { it.browseId.startsWith("UC") })
  }

  @Test
  fun aSearchWithoutArtistsHasNone() {
    assertTrue(YtArtistParser.artists(body("search-artists-none.json")).isEmpty())
    assertTrue(YtArtistParser.artists("""{"contents":{}}""").isEmpty())
  }

  @Test
  fun readsAudiencesInEveryUnit() {
    assertEquals(75_100_000L, YtArtistParser.audience("75.1M monthly audience"))
    assertEquals(2_400L, YtArtistParser.audience("2.4K subscribers"))
    assertEquals(1_200_000_000L, YtArtistParser.audience("1.2B subscribers"))
    assertEquals(3L, YtArtistParser.audience("3 subscribers"))
    assertNull(YtArtistParser.audience("Artist"))
  }

  @Test
  fun readsTheArtistsNameAndTopSongs() {
    val page = YtArtistParser.page(body("artist-page.json"))!!
    assertEquals("Daft Punk", page.name)
    assertEquals(5, page.songs.size)
    val song = page.songs.first()
    assertEquals("khnokW3Mw24", song.videoId)
    assertEquals("Instant Crush (feat. Julian Casablancas)", song.title)
    assertEquals(listOf("Daft Punk", "Julian Casablancas"), song.artists)
    assertEquals("Random Access Memories", song.album)
    assertEquals("MPREb_K8qWMWVqXGi", song.albumId)
    assertNull("an artist page lists plays, not lengths", song.durationMs)
    assertTrue(song.artworkUrl!!.startsWith("https://"))
  }

  @Test
  fun readsTheSongsShelfsSeeAllPlaylist() {
    val page = YtArtistParser.page(body("artist-page.json"))!!
    assertEquals("OLAK5uy_lNVBcjNtiCwq-n95uoxJ-Gd4vsfMkyZNs", page.songsPlaylistId)
  }

  @Test
  fun readsTheChannelSubscribeFollowsWhichIsNotThePagesBrowseId() {
    assertEquals("UC_kRDKYrUlrbtrSiyu5Tflg", YtArtistParser.page(body("artist-page.json"))!!.channelId)
    assertNull(YtArtistParser.page(pageWithSections())!!.channelId)
  }

  @Test
  fun aSongsShelfLinkedOnlyFromItsTitleStillHasItsPlaylist() {
    val playlist = """{"browseEndpoint":{"browseId":"VLOLAK5uy_title",""" +
      """"browseEndpointContextSupportedConfigs":{"browseEndpointContextMusicConfig":""" +
      """{"pageType":"MUSIC_PAGE_TYPE_PLAYLIST"}}}}"""
    val page = YtArtistParser.page(
      pageWithSections(
        """{"musicShelfRenderer":{"title":{"runs":[{"text":"Top songs","navigationEndpoint":$playlist}]},""" +
          """"contents":[]}}""",
      ),
    )!!
    assertEquals("OLAK5uy_title", page.songsPlaylistId)
  }

  @Test
  fun aPageWithoutASongsPlaylistHasNone() {
    assertNull(YtArtistParser.page(pageWithSections())!!.songsPlaylistId)
    val notAPlaylist = """{"browseEndpoint":{"browseId":"UCelsewhere",""" +
      """"browseEndpointContextSupportedConfigs":{"browseEndpointContextMusicConfig":""" +
      """{"pageType":"MUSIC_PAGE_TYPE_ARTIST"}}}}"""
    val page = YtArtistParser.page(
      pageWithSections("""{"musicShelfRenderer":{"bottomEndpoint":$notAPlaylist,"contents":[]}}"""),
    )!!
    assertNull(page.songsPlaylistId)
  }

  /** An artist page named "X" whose sections are [sections] (written as JSON). */
  private fun pageWithSections(vararg sections: String) =
    """{"header":{"musicImmersiveHeaderRenderer":{"title":{"runs":[{"text":"X"}]}}},""" +
      """"contents":{"singleColumnBrowseResultsRenderer":{"tabs":[{"tabRenderer":{"content":""" +
      """{"sectionListRenderer":{"contents":[${sections.joinToString(",")}]}}}}]}}}"""

  @Test
  fun readsTheArtistsImageAsASquare() {
    val page = YtArtistParser.page(body("artist-page.json"))!!
    assertEquals(
      "https://lh3.googleusercontent.com/qLhu6Py_4_xoBsoubKQsXlhOQGqU9YU1ZRAbFusF0LlrPkXbbpu7bEh-k_ZtE4JwLgubvucAQqcK1hRk=w544-h544-p-l90-rj",
      page.artworkUrl,
    )
    val bare = """{"header":{"musicImmersiveHeaderRenderer":{"title":{"runs":[{"text":"X"}]}}},""" +
      """"contents":{"singleColumnBrowseResultsRenderer":{"tabs":[{"tabRenderer":{"content":""" +
      """{"sectionListRenderer":{"contents":[]}}}}]}}}"""
    assertNull(YtArtistParser.page(bare)!!.artworkUrl)
  }

  /** A page whose header is [header] (keys and values written as JSON) and has no sections. */
  private fun pageWithHeader(header: String) =
    """{"header":{"musicVisualHeaderRenderer":{"title":{"runs":[{"text":"X"}]},$header}},""" +
      """"contents":{"singleColumnBrowseResultsRenderer":{"tabs":[{"tabRenderer":{"content":""" +
      """{"sectionListRenderer":{"contents":[]}}}}]}}}"""

  private fun picture(url: String) =
    """{"musicThumbnailRenderer":{"thumbnail":{"thumbnails":[{"url":"$url"}]}}}"""

  @Test
  fun aVisualHeadersPortraitWinsOverItsBanner() {
    val page = YtArtistParser.page(
      pageWithHeader(
        """"thumbnail":${picture("https://lh3.googleusercontent.com/banner=w1080-h450-p-l90-rj")},""" +
          """"foregroundThumbnail":${picture("https://lh3.googleusercontent.com/avatar=w226-h226-p-l90-rj")}""",
      ),
    )!!
    assertEquals("https://lh3.googleusercontent.com/avatar=w544-h544-p-l90-rj", page.artworkUrl)
  }

  @Test
  fun aPictureWithoutAThumbnailRendererFallsThroughToTheOther() {
    val portraitOnly = YtArtistParser.page(
      pageWithHeader(
        """"thumbnail":{"croppedSquareThumbnailRenderer":{}},""" +
          """"foregroundThumbnail":${picture("https://lh3.googleusercontent.com/avatar=w226-h226-p-l90-rj")}""",
      ),
    )!!
    assertEquals("https://lh3.googleusercontent.com/avatar=w544-h544-p-l90-rj", portraitOnly.artworkUrl)
    val bannerOnly = YtArtistParser.page(
      pageWithHeader(
        """"thumbnail":${picture("https://lh3.googleusercontent.com/banner=w1080-h450-p-l90-rj")},""" +
          """"foregroundThumbnail":{}""",
      ),
    )!!
    assertEquals("https://lh3.googleusercontent.com/banner=w544-h544-p-l90-rj", bannerOnly.artworkUrl)
  }

  @Test
  fun readsTheArtistsAlbumsAndSingles() {
    val page = YtArtistParser.page(body("artist-page.json"))!!
    assertEquals(10, page.albums.size)
    assertEquals(
      YtShelfItem.Album(
        browseId = "MPREb_OgeEnoHTsCm",
        title = "Random Access Memories (Drumless Edition)",
        artists = listOf("Daft Punk"),
        year = 2023,
        artworkUrl = page.albums.first().artworkUrl,
      ),
      page.albums.first(),
    )
    assertNotNull(page.albums.first().artworkUrl)
    assertEquals(10, page.singles.size)
    assertEquals("GLBTM (Studio Outtakes)", page.singles.first().title)
    assertEquals("MPREb_X1DQ1j0PPrX", page.singles.first().browseId)
    assertEquals(2023, page.singles.first().year)
    assertEquals(listOf("Daft Punk"), page.singles.first().artists)
  }

  @Test
  fun readsTheArtistsFansMightAlsoLike() {
    val similar = YtArtistParser.page(body("artist-page.json"))!!.similar
    assertEquals(10, similar.size)
    assertEquals(
      YtArtistCandidate(
        name = "Gesaffelstein",
        browseId = "UCq7VAQmXDurV-9VN2bSFXvw",
        audience = 23_100_000L,
        artworkUrl = "https://yt3.googleusercontent.com/O_rI9mhwQw3m0Sq3RqAb4dHHQV05k30zB1KriF9rS0smdQvhj9bcuQAIQClcDAmO3oIq4a91xN1zPUAD=w544-h544-p-l90-rj",
      ),
      similar.first(),
    )
    assertEquals(
      listOf("The Chemical Brothers", "Tame Impala", "MGMT"),
      similar.drop(1).take(3).map { it.name },
    )
    assertEquals("Mr. Oizo", similar[7].name)
    assertEquals(27_900L, similar[7].audience)
    assertEquals("Ten Years After", YtArtistParser.page(body("artist-page-no-singles.json"))!!.similar.first().name)
  }

  @Test
  fun readsAboutDescriptionAndCountsFromTheRecordedArtistPage() {
    val page = YtArtistParser.page(body("artist-page.json"))!!
    assertTrue(page.description!!.startsWith("Daft Punk were a French electronic music duo"))
    assertEquals("7.19M", page.subscribers)
    assertEquals("6,030,217,324", page.views)
  }

  @Test
  fun missingAboutFieldsStayMissing() {
    val page = YtArtistParser.page(pageWithHeader(""""description":{"runs":[{"text":" "}]}"""))!!
    assertNull(page.description)
    assertNull(page.subscribers)
    assertNull(page.views)
  }

  @Test
  fun aPageWithoutSimilarArtistsHasNone() {
    assertTrue(YtArtistParser.page(pageWithSections())!!.similar.isEmpty())
    val album = """{"musicTwoRowItemRenderer":{"title":{"runs":[{"text":"Not an artist"}]},""" +
      """"navigationEndpoint":{"browseEndpoint":{"browseId":"MPREb_x",""" +
      """"browseEndpointContextSupportedConfigs":{"browseEndpointContextMusicConfig":""" +
      """{"pageType":"MUSIC_PAGE_TYPE_ALBUM"}}}}}}"""
    val shelf = """{"musicCarouselShelfRenderer":{"header":{"musicCarouselShelfBasicHeaderRenderer":""" +
      """{"title":{"runs":[{"text":"Fans might also like"}]}}},"contents":[$album]}}"""
    assertTrue(YtArtistParser.page(pageWithSections(shelf))!!.similar.isEmpty())
  }

  @Test
  fun leavesOutVideosPlaylistsAndOtherArtists() {
    val page = YtArtistParser.page(body("artist-page.json"))!!
    val ids = page.albums.map { it.browseId } + page.singles.map { it.browseId }
    assertTrue(ids.all { it.startsWith("MPREb_") })
  }

  @Test
  fun anArtistWithoutSinglesHasNone() {
    val page = YtArtistParser.page(body("artist-page-no-singles.json"))!!
    assertEquals("Nirvana", page.name)
    assertEquals(5, page.songs.size)
    assertEquals("Rainbow Chaser", page.songs.first().title)
    assertEquals(10, page.albums.size)
    assertTrue(page.singles.isEmpty())
  }

  @Test
  fun anAnswerThatIsNotAnArtistPageIsNone() {
    assertNull(YtArtistParser.page("""{"contents":{}}"""))
    assertNull(YtArtistParser.page(body("album-page.json")))
  }

  /**
   * `browse` of `FEmusic_charts` signed out and without a country (YouTube Music
   * picked Brazil), trimmed to the video charts' first tile and five top artists.
   */
  @Test
  fun readsTheChartsTopArtistsInOrder() {
    val artists = YtArtistParser.chartArtists(body("charts-signed-out.json"))
    assertEquals(
      listOf("Henrique & Juliano", "MC Ryan SP", "Marília Mendonça", "Netto Brito", "MC MENO K"),
      artists.map { it.name },
    )
    assertEquals("UCt8Ihy3hj9uHGXKTpO214AQ", artists.first().browseId)
    assertEquals(17_700_000L, artists.first().audience)
  }

  @Test
  fun aPageWithoutTopArtistsHasNone() {
    assertEquals(emptyList<YtArtistCandidate>(), YtArtistParser.chartArtists("""{"contents":{}}"""))
    assertEquals(emptyList<YtArtistCandidate>(), YtArtistParser.chartArtists(body("explore-shelves.json")))
  }
}
