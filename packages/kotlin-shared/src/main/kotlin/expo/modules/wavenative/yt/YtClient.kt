// The response walk in this file follows Metrolist's `SearchFilter` parameters
// (https://github.com/MetrolistGroup/Metrolist, GNU GPL version 3, Copyright (C) Metrolist
// contributors), and is credited here as derived code (upstream revision not recorded). Modified by
// Wave from 2026-10-13 on, and conveyed under the GNU GPL version 3 (LICENSE, NOTICE.md).

package expo.modules.wavenative.yt

import com.metrolist.innertubex.InnerTube
import com.metrolist.innertubex.InnerTubeHttpException
import com.metrolist.innertubex.extraction.TokenProvider
import com.metrolist.innertubex.models.YouTubeClient
import com.metrolist.innertubex.models.YouTubeLocale
import expo.modules.wavenative.log.WaveLog
import expo.modules.wavenative.net.NetworkMeters
import expo.modules.wavenative.net.meteredBy
import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.serialization.kotlinx.json.json
import java.util.Locale
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json

/**
 * What [YtClient] takes from the device it runs on: the HTTP client, the YT Music switch, the
 * network, where the session and the visitor data are kept, and the proof-of-origin tokens.
 * The phone's is `AndroidYtClient`'s; the desktop's lives in its JVM entry point.
 */
interface YtPlatform {
  /**
   * The HTTP client every request goes out on, recording player requests into [lookups] and
   * counting runs' bytes into [meters]: usually [ytHttpClient].
   */
  fun http(lookups: YtLookupAttempts, meters: NetworkMeters): HttpClient

  /** Whether YT Music is on (Settings), kept across launches. */
  var enabled: Boolean

  /** Whether there is a network to try at all; without one a request fails as offline unsent. */
  fun hasNetwork(): Boolean

  /** Whether the device is online, to tell a failure offline from YouTube failing ([YtFailure.of]). */
  fun online(): Boolean

  /** Where the signed-in session is kept: storage that is never backed up, synced or logged. */
  val sessionStore: YtSessionStore

  /** Where the visitor data is kept across launches ([YtVisitorData]). */
  val visitorData: YtVisitorStore

  /** The proof-of-origin tokens the web client needs, minted the device's way. Asked for once. */
  fun tokens(): TokenProvider
}

/**
 * The HTTP client YouTube Music's requests take on the JVM: OkHttp, recording player requests
 * ([YtPlayerRecorder]) and metered ([meteredBy]). innertubex brings no HTTP engine and sends
 * `@Serializable` bodies, hence content negotiation.
 */
fun ytHttpClient(lookups: YtLookupAttempts, meters: NetworkMeters): HttpClient =
  HttpClient(OkHttp) {
    engine { addInterceptor(YtPlayerRecorder(lookups)) }
    meteredBy(meters)
    // innertubex checks statuses and retries transient failures itself.
    expectSuccess = false
    install(ContentNegotiation) {
      json(Json { ignoreUnknownKeys = true; explicitNulls = false; encodeDefaults = true })
    }
    install(HttpTimeout) {
      requestTimeoutMillis = 20_000
      connectTimeoutMillis = 10_000
      socketTimeoutMillis = 20_000
    }
  }

/**
 * Wave's one connection to YouTube Music, shared by everything native in the
 * process (the `WaveYtMusic` module now; the playback service and downloads
 * next). It owns the HTTP client and innertubex's session, refuses every
 * request while YT Music is off, and turns failures into a [YtFailure].
 *
 * innertubex only sends requests; [YtSearchParser] reads the answers. Wave
 * never calls innertubex's playback-reporting endpoints, and only ever plays
 * the audio stream itself, so no ad is requested or shown.
 */
class YtClient(private val platform: YtPlatform) {
  /**
   * The player requests sent for the songs whose stream is being looked up, with YouTube's
   * answers ([YtPlayerRecorder]): what a failed lookup logs ([YtStreamResolver]).
   */
  val lookups = YtLookupAttempts()

  /**
   * What each run JS measures (a mix build, a Magic Queue batch) asked of YouTube Music: the
   * requests made inside its [expo.modules.wavenative.net.NetworkMeter], and their bytes on the wire.
   */
  val meters = NetworkMeters()

  /** The device's HTTP client for YouTube ([YtPlatform.http]). */
  val http: HttpClient by lazy { platform.http(lookups, meters) }

  private val tube: InnerTube by lazy {
    InnerTube(http).apply {
      // Wave is in English; the country sets what YouTube Music offers.
      locale = YouTubeLocale(gl = Locale.getDefault().country.ifEmpty { "US" }, hl = "en")
    }
  }

  /**
   * Stream addresses for playing and downloading YT Music songs, through this
   * client's session ([YtStreamResolver]).
   */
  val streams: YtStreamResolver by lazy {
    YtStreamResolver(this, YtVisitorData(platform.visitorData), platform.tokens())
  }

  /**
   * innertubex, with the session every request goes out with: the signed-in
   * account's ([session]), restored before the first request, or none.
   */
  val innerTube: InnerTube
    get() = tube.also { session }

  /**
   * The YouTube account requests go out as, kept in [YtPlatform.sessionStore]
   * (never in a backup, never shown to JS or logged).
   */
  val session: YtSession by lazy {
    YtSession(
      platform.sessionStore,
      rejects = { it is InnerTubeHttpException && it.status.value == 401 },
    ) { tube.use(it) }
  }

  /** Whether YT Music is on (Settings); kept here so native callers see it without JS. */
  var enabled: Boolean
    get() = platform.enabled
    set(on) {
      platform.enabled = on
    }

  /** Songs on YT Music for [query]: YouTube Music's "Songs" search, the first page. A failure is logged. */
  suspend fun searchSongs(query: String): YtSearchPage = logged("Songs search \"$query\"") {
    request {
      val body = searched { it.search(YouTubeClient.WEB_REMIX, query, params = FILTER_SONGS) }
      YtSearchParser.songs(body)
    }
  }

  suspend fun searchVideos(query: String): YtSearchPage = logged("Videos search \"$query\"") {
    request {
      val body = searched { it.search(YouTubeClient.WEB_REMIX, query, params = FILTER_VIDEOS) }
      YtSearchParser.songs(body)
    }
  }

  /** Artists on YT Music named like [query]: YouTube Music's "Artists" search, the first page. A failure is logged. */
  suspend fun searchArtists(query: String): List<YtArtistCandidate> = logged("Artists search \"$query\"") {
    request {
      val body = searched { it.search(YouTubeClient.WEB_REMIX, query, params = FILTER_ARTISTS) }
      YtArtistParser.artists(body)
    }
  }

  /**
   * Asks a search signed out, whatever the account (#2005): an account's answer can lack a song
   * the signed-out one has ("confident demi" without Demi Lovato's), and the same query should
   * get the same answer on every phone.
   */
  private suspend fun searched(ask: suspend (InnerTube) -> HttpResponse): String =
    signedOut { tube -> ask(tube).bodyAsText() }

  /**
   * Runs the search [what], writing its failure to the app log as native code saw it
   * ([YtFailure.failedLine]) before it reaches JS: in the background too, however slow JS is.
   */
  private suspend fun <T> logged(what: String, search: suspend () -> T): T =
    try {
      search()
    } catch (e: YtException) {
      WaveLog.w(LOG_TAG, YtFailure.failedLine(what, e))
      throw e
    }

  /** Albums, singles and EPs on YT Music for [query]: YouTube Music's "Albums" search, the first page. */
  suspend fun searchAlbums(query: String): List<YtShelfItem.Album> = request {
    val body = searched { it.search(YouTubeClient.WEB_REMIX, query, params = FILTER_ALBUMS) }
    YtSearchParser.albums(body)
  }

  /**
   * Community playlists on YT Music for [query]: YouTube Music's "Community playlists" search,
   * the first page. A failure is logged.
   */
  suspend fun searchCommunityPlaylists(query: String): List<YtCommunityPlaylist> =
    logged("Community playlists search \"$query\"") {
      request {
        val body =
          searched { it.search(YouTubeClient.WEB_REMIX, query, params = FILTER_COMMUNITY_PLAYLISTS) }
        YtSearchParser.communityPlaylists(body)
      }
    }

  /**
   * Signs in with [credentials] from the sign-in page, once YouTube Music
   * says whose account they are. A session it doesn't accept fails.
   */
  suspend fun signIn(credentials: YtCredentials): YtSessionState = request {
    when (val menu = accountMenu(credentials)) {
      is YtAccountMenu.SignedIn -> session.signedIn(credentials, menu.account)
      YtAccountMenu.SignedOut -> throw YtException(YtFailure.FAILED)
    }
    session.state
  }

  /**
   * Asks YouTube Music whose account the session is, picking up a new name
   * or picture, or finding that it expired. Without an answer (offline, off,
   * YouTube failing) the session stays as it was.
   */
  suspend fun checkSession(): YtSessionState {
    val current = session.state as? YtSessionState.SignedIn ?: return session.state
    try {
      request { session.checked(current.credentials, accountMenu(current.credentials)) }
    } catch (_: YtException) {
      // No answer says nothing about the session.
    }
    return session.state
  }

  /**
   * [block] on a session of its own, signed out whatever the account: no
   * cookie and no account, only this client's visitor data and locale.
   */
  suspend fun <T> signedOut(block: suspend (InnerTube) -> T): T {
    val tube = innerTube.createIsolatedSession(includeAccount = false)
    try {
      return block(tube)
    } finally {
      tube.close()
    }
  }

  /** The account menu as [credentials] see it, asked on a session of its own. */
  private suspend fun accountMenu(credentials: YtCredentials): YtAccountMenu {
    val asked = tube.createIsolatedSession(includeAccount = false).apply { use(credentials) }
    try {
      val response = asked.accountMenu(YouTubeClient.WEB_REMIX)
      return YtAccountMenu.read(response.status.value, response.bodyAsText())
    } finally {
      asked.close()
    }
  }

  /**
   * Sends requests as the account of [credentials], or signed out for null.
   * The visitor data isn't the account's, so it stays as it is.
   */
  private fun InnerTube.use(credentials: YtCredentials?) {
    replaceSession(
      cookie = credentials?.cookie,
      visitorData = visitorData,
      dataSyncId = credentials?.dataSyncId,
      authUser = credentials?.authUser ?: "0",
      useLoginForBrowse = credentials != null,
    )
  }

  /**
   * Runs one YT Music request off the main thread: refused while off, not
   * tried without a network, and any failure reported as a [YtException].
   * A request YouTube refuses because the session expired is asked again
   * signed out, once (see [YtSession.expireIfRejected]).
   */
  suspend fun <T> request(block: suspend () -> T): T {
    if (!enabled) throw YtException(YtFailure.DISABLED)
    if (!platform.hasNetwork()) throw YtException(YtFailure.OFFLINE)
    return try {
      withContext(Dispatchers.IO) { block() }
    } catch (e: CancellationException) {
      throw e
    } catch (e: YtException) {
      throw e
    } catch (e: Throwable) {
      if (session.expireIfRejected(e)) return request(block)
      throw YtException(YtFailure.of(e, online()), e)
    }
  }

  /** Whether a failure happened online: else it's the device being offline ([YtPlatform.online]). */
  fun online(): Boolean = platform.online()

  companion object {
    private const val LOG_TAG = "WaveYtMusic"

    /** YouTube Music's "Songs" search filter (as Metrolist's `SearchFilter.FILTER_SONG`). */
    const val FILTER_VIDEOS = "EgWKAQIQAWoKEAkQChAFEAMQBA%3D%3D"
    const val FILTER_SONGS = "EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D"

    /** YouTube Music's "Artists" search filter (as Metrolist's `SearchFilter.FILTER_ARTIST`). */
    const val FILTER_ARTISTS = "EgWKAQIgAWoKEAkQChAFEAMQBA%3D%3D"

    /** YouTube Music's "Albums" search filter (as Metrolist's `SearchFilter.FILTER_ALBUM`). */
    const val FILTER_ALBUMS = "EgWKAQIYAWoKEAkQChAFEAMQBA%3D%3D"

    /** YouTube Music's "Community playlists" search filter (as Metrolist's `SearchFilter.FILTER_COMMUNITY_PLAYLIST`). */
    const val FILTER_COMMUNITY_PLAYLISTS = "EgeKAQQoAEABagoQAxAEEAoQCRAF"
  }
}
