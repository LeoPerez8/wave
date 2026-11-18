package spike

import com.metrolist.innertubex.InnerTube
import com.metrolist.innertubex.cipher.YouTubeCipherService
import com.metrolist.innertubex.extraction.AudioQuality
import com.metrolist.innertubex.extraction.ContentHints
import com.metrolist.innertubex.extraction.InnerTubeExtractor
import com.metrolist.innertubex.extraction.PoTokenResult
import com.metrolist.innertubex.extraction.StreamResolveException
import com.metrolist.innertubex.extraction.TokenProvider
import com.metrolist.innertubex.extraction.TokenProviderCapabilities
import com.metrolist.innertubex.extraction.YtConfigParser
import com.metrolist.innertubex.extraction.YtConfigParserImpl
import com.metrolist.innertubex.extraction.strategy.PoTokenProviderKind
import com.metrolist.innertubex.models.YouTubeClient
import com.metrolist.innertubex.models.YouTubeLocale
import expo.modules.wavenative.yt.YtAccountMenu
import expo.modules.wavenative.yt.YtCredentials
import expo.modules.wavenative.yt.YtSearchParser
import expo.modules.wavenative.yt.YtSignInPage
import expo.modules.wavenative.yt.YtStreams
import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.call.body
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.statement.bodyAsText
import io.ktor.serialization.kotlinx.json.json
import java.io.PrintStream
import java.lang.management.ManagementFactory
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

/*
 * Throwaway spike for ticket 17. A JSON-lines server on stdin/stdout, the shape Electron's main
 * process would talk to:
 *
 *   host -> jvm  {"id":1,"method":"search","params":{"query":"..."}}
 *   jvm  -> host {"id":1,"result":{...}}            or {"id":1,"error":{"code":"...","message":"..."}}
 *   jvm  -> host {"id":"t1","method":"poToken","params":{"identifiers":["<visitorData>","<videoId>"]}}
 *   host -> jvm  {"id":"t1","result":{"tokens":["...","..."]}}   (or an error: no token)
 *   jvm  -> host {"event":"ready", ...}
 *
 * stdout carries only protocol lines; logs go to stderr. Nothing secret is ever logged.
 */

private val json = Json { ignoreUnknownKeys = true; explicitNulls = false; encodeDefaults = true }
private val startNanos = System.nanoTime()
private lateinit var out: PrintStream
private val outLock = Any()

private fun send(line: JsonObject) = synchronized(outLock) {
  out.println(json.encodeToString(JsonObject.serializer(), line))
  out.flush()
}

private fun log(msg: String) = System.err.println("[yt-jvm] $msg")

/** Requests the JVM makes of the host (proof-of-origin tokens), and their pending answers. */
private object Host {
  private val pending = ConcurrentHashMap<String, CompletableDeferred<JsonElement>>()
  private val ids = AtomicLong()

  suspend fun call(method: String, params: JsonObject, timeoutMs: Long): JsonElement? {
    val id = "j${ids.incrementAndGet()}"
    val answer = CompletableDeferred<JsonElement>()
    pending[id] = answer
    send(buildJsonObject { put("id", id); put("method", method); put("params", params) })
    return withTimeoutOrNull(timeoutMs) { answer.await() }.also { pending.remove(id) }
  }

  fun answer(id: String, line: JsonObject) {
    pending.remove(id)?.complete(line["result"] ?: JsonNull)
  }
}

/**
 * The desktop twin of the phone's YtPoTokens: innertubex asks for tokens, the host (Electron's
 * hidden window running the same BotGuard page) mints them. No token in time: go on without,
 * as the phone does.
 */
private class HostTokenProvider : TokenProvider {
  override val capabilities =
    TokenProviderCapabilities(providers = setOf(PoTokenProviderKind.WEB_BOTGUARD), usesWebView = true)

  var asked = 0
  var minted = 0

  override suspend fun getPoToken(videoId: String, visitorData: String, cookie: String?): PoTokenResult? {
    if (System.getenv("SPIKE_NO_TOKENS") == "1") return null
    asked++
    val params = buildJsonObject {
      put("identifiers", buildJsonArray { add(JsonPrimitive(visitorData)); add(JsonPrimitive(videoId)) })
    }
    val result = Host.call("poToken", params, 8_000) as? JsonObject ?: return null
    val tokens = result["tokens"] as? kotlinx.serialization.json.JsonArray ?: return null
    if (tokens.size != 2) return null
    minted++
    return PoTokenResult(
      playerRequestToken = tokens[0].jsonPrimitive.content,
      streamingDataToken = tokens[1].jsonPrimitive.content,
      visitorData = visitorData,
    )
  }
}

private class Client {
  val http = HttpClient(OkHttp) {
    expectSuccess = false
    install(ContentNegotiation) { json(Json { ignoreUnknownKeys = true; explicitNulls = false; encodeDefaults = true }) }
    install(HttpTimeout) { requestTimeoutMillis = 20_000; connectTimeoutMillis = 10_000; socketTimeoutMillis = 20_000 }
  }
  val tube = InnerTube(http).apply { locale = YouTubeLocale(gl = "BR", hl = "en") }
  val tokens = HostTokenProvider()
  private val sessionLock = Mutex()
  var credentials: YtCredentials? = null

  val extractor: InnerTubeExtractor by lazy {
    val cipher = YouTubeCipherService(http)
    InnerTubeExtractor(
      configParser = YtConfigParserImpl(http, tube, cipherService = cipher).withEmbeddedFallback(),
      cipherService = cipher,
      innerTube = tube,
      tokenProvider = tokens,
    )
  }

  suspend fun search(query: String): JsonElement {
    val response = tube.search(YouTubeClient.WEB_REMIX, query, params = FILTER_SONGS)
    val page = YtSearchParser.songs(response.bodyAsText())
    return buildJsonObject {
      put("count", page.songs.size)
      put("songs", buildJsonArray {
        page.songs.take(5).forEach { s ->
          add(buildJsonObject {
            put("videoId", s.videoId); put("title", s.title); put("artists", s.artists.joinToString(", "))
            put("album", s.album); put("durationMs", s.durationMs)
          })
        }
      })
    }
  }

  /** Every player client innertubex knows but the web ones: forces the path that needs a token. */
  private val nonWebClients: Set<String> by lazy {
    YouTubeClient.Companion::class.java.methods
      .filter { it.name.startsWith("get") && it.returnType == YouTubeClient::class.java && it.parameterCount == 0 }
      .map { (it.invoke(YouTubeClient.Companion) as YouTubeClient).clientName }
      .filter { it != "WEB_REMIX" && it != "WEB" }
      .toSet()
  }

  suspend fun resolve(videoId: String, preferM4a: Boolean, probe: Boolean, webOnly: Boolean = false): JsonElement {
    val hints = ContentHints().withStreamCapabilities(allowHls = false, allowSabr = false, allowBoundedRange = false)
    val started = System.nanoTime()
    val asked0 = tokens.asked
    val minted0 = tokens.minted
    val extracted = extractor.extract(
      videoId,
      hints,
      excludedClients = if (webOnly) nonWebClients else emptySet(),
      audioQuality = AudioQuality.valueOf(YtStreams.audioQuality(preferM4a)),
    ) ?: throw StreamResolveException(StreamResolveException.Reason.NO_PLAYABLE_STREAM, "No stream")
    val ms = (System.nanoTime() - started) / 1_000_000
    val mime = extracted.mimeType
    if (extracted.sabrBootstrap != null || mime == null || !YtStreams.fits(mime, preferM4a)) {
      throw StreamResolveException(StreamResolveException.Reason.NO_PLAYABLE_STREAM, "No fitting audio stream")
    }
    // Proves the address plays: the first 64 KiB, with the resolver's headers, as the engine would.
    var probeStatus: Int? = null
    var probeBytes: Int? = null
    if (probe) {
      val r = http.get(extracted.audioUrl) {
        extracted.headers.forEach { (k, v) -> header(k, v) }
        header("Range", "bytes=0-65535")
      }
      probeStatus = r.status.value
      probeBytes = r.body<ByteArray>().size
    }
    return buildJsonObject {
      put("client", extracted.clientName)
      put("itag", extracted.itag)
      put("mimeType", YtStreams.mimeType(mime, extracted.codecs))
      put("bitrate", extracted.bitrate)
      put("contentLength", extracted.contentLengthBytes)
      put("host", extracted.audioUrl.substringAfter("://").substringBefore('/'))
      put("headerNames", buildJsonArray { extracted.headers.keys.forEach { add(JsonPrimitive(it)) } })
      put("resolveMs", ms)
      put("tokensAsked", tokens.asked - asked0)
      put("tokensMinted", tokens.minted - minted0)
      put("probeStatus", probeStatus)
      put("probeBytes", probeBytes)
    }
  }

  /** The phone's sign-in, minus the web view: the host read the cookie and ytcfg, we check whose it is. */
  suspend fun signIn(cookie: String, evaluatedConfig: String?): JsonElement = sessionLock.withLock {
    val creds = YtSignInPage.credentials(cookie, evaluatedConfig)
      ?: return buildJsonObject { put("state", "signedOut"); put("why", "no session cookie") }
    val asked = tube.createIsolatedSession(includeAccount = false)
    asked.replaceSession(creds.cookie, asked.visitorData, creds.dataSyncId, creds.authUser, true)
    val menu = try {
      val r = asked.accountMenu(YouTubeClient.WEB_REMIX)
      YtAccountMenu.read(r.status.value, r.bodyAsText())
    } finally {
      asked.close()
    }
    when (menu) {
      is YtAccountMenu.SignedIn -> {
        credentials = creds
        tube.replaceSession(creds.cookie, tube.visitorData, creds.dataSyncId, creds.authUser, true)
        // Never echo the name or e-mail: the spike's output may be pasted into a report.
        buildJsonObject { put("state", "signedIn"); put("hasEmail", menu.account.email != null) }
      }
      YtAccountMenu.SignedOut -> buildJsonObject { put("state", "signedOut"); put("why", "account menu") }
    }
  }

  private fun YtConfigParser.withEmbeddedFallback(): YtConfigParser =
    object : YtConfigParser by this {
      override suspend fun fetchConfig(videoId: String, useLoginCookies: Boolean) =
        try {
          this@withEmbeddedFallback.fetchConfig(videoId, useLoginCookies)
        } catch (_: IllegalStateException) {
          this@withEmbeddedFallback.fetchEmbeddedConfig(videoId, useLoginCookies = false)
        }
    }

  companion object {
    const val FILTER_SONGS = "EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D"
  }
}

private fun memory(): JsonObject {
  val rt = Runtime.getRuntime()
  val mx = ManagementFactory.getMemoryMXBean()
  return buildJsonObject {
    put("heapUsedMb", (rt.totalMemory() - rt.freeMemory()) / 1_048_576.0)
    put("heapCommittedMb", rt.totalMemory() / 1_048_576.0)
    put("nonHeapUsedMb", mx.nonHeapMemoryUsage.used / 1_048_576.0)
    put("pid", ProcessHandle.current().pid())
  }
}

private suspend fun handle(client: Client, method: String, params: JsonObject?): JsonElement = when (method) {
  "search" -> client.search(params!!["query"]!!.jsonPrimitive.content)
  "resolve" -> client.resolve(
    params!!["videoId"]!!.jsonPrimitive.content,
    params["preferM4a"]?.jsonPrimitive?.contentOrNull == "true",
    params["probe"]?.jsonPrimitive?.contentOrNull != "false",
    params["webOnly"]?.jsonPrimitive?.contentOrNull == "true",
  )
  "signIn" -> client.signIn(params!!["cookie"]!!.jsonPrimitive.content, params["config"]?.jsonPrimitive?.contentOrNull)
  "memory" -> memory()
  "gc" -> { System.gc(); memory() }
  else -> throw IllegalArgumentException("unknown method $method")
}

fun main() {
  out = PrintStream(java.io.FileOutputStream(java.io.FileDescriptor.out), false, "UTF-8")
  System.setOut(System.err) // Nothing but protocol lines on the real stdout.
  val client = Client()
  val jvmStartMs = ManagementFactory.getRuntimeMXBean().startTime
  send(buildJsonObject {
    put("event", "ready")
    put("mainMs", (System.nanoTime() - startNanos) / 1_000_000)
    put("sinceJvmStartMs", System.currentTimeMillis() - jvmStartMs)
    put("java", System.getProperty("java.version"))
  })
  runBlocking(Dispatchers.Default) {
    val reader = System.`in`.bufferedReader(Charsets.UTF_8)
    while (true) {
      val text = kotlinx.coroutines.withContext(Dispatchers.IO) { reader.readLine() } ?: break
      if (text.isBlank()) continue
      val line = json.parseToJsonElement(text).jsonObject
      val id = line["id"]?.jsonPrimitive?.content ?: continue
      val method = line["method"]?.jsonPrimitive?.contentOrNull
      if (method == null) { Host.answer(id, line); continue }
      launch {
        val reply = try {
          buildJsonObject { put("id", line["id"]!!); put("result", handle(client, method, line["params"] as? JsonObject)) }
        } catch (e: Throwable) {
          log("$method failed: ${e::class.simpleName}")
          buildJsonObject {
            put("id", line["id"]!!)
            put("error", buildJsonObject {
              put("code", (e as? StreamResolveException)?.reason?.name ?: e::class.simpleName)
              put("message", (e.message ?: "").take(200))
            })
          }
        }
        send(reply)
      }
    }
    client.http.close()
  }
}
