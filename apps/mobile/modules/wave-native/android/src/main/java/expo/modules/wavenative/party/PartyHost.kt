package expo.modules.wavenative.party

import android.content.Context
import expo.modules.wavenative.artwork.ArtworkUris
import expo.modules.wavenative.player.JsRuntime
import expo.modules.wavenative.player.PlayerMediaItems
import expo.modules.wavenative.tags.CoverDownload
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.wifi.WifiManager
import java.util.concurrent.Executors
import androidx.media3.common.MediaItem
import androidx.media3.common.Timeline
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.media3.common.Player
import java.io.File
import java.net.Inet4Address
import java.net.NetworkInterface
import org.json.JSONArray
import org.json.JSONObject

internal data class PartyNetwork(
  val lan: PartyLan,
  val wifi: Boolean,
  val name: String?,
  val identity: String,
) {
  fun describe() = mapOf(
    "kind" to if (wifi) "wifi" else "hotspot",
    "name" to name,
    "address" to lan.address.hostAddress,
  )
}

/** Enumerate only Wi-Fi networks and local AP interfaces. Never choose the default cellular route. */
@Suppress("DEPRECATION")
internal fun partyNetwork(context: Context): PartyNetwork? = runCatching {
  val connections = context.getSystemService(ConnectivityManager::class.java)
  val interfaces = mutableSetOf<String>()
  for (network in connections.allNetworks) {
    val link = connections.getLinkProperties(network) ?: continue
    link.interfaceName?.let { interfaces.add(it) }
    val caps = connections.getNetworkCapabilities(network) ?: continue
    if (!caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
      !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)) continue
    val ip = link.linkAddresses.firstOrNull { it.address is Inet4Address && it.prefixLength > 0 } ?: continue
    // Android may withhold the SSID. No location access is needed to host a party.
    val name = runCatching {
      context.applicationContext.getSystemService(WifiManager::class.java).connectionInfo?.ssid
        ?.trim('"')?.takeUnless { it.isBlank() || it == WifiManager.UNKNOWN_SSID }
    }.getOrNull()
    return PartyNetwork(PartyLan(ip.address, ip.prefixLength), true, name, network.toString())
  }
  for (device in NetworkInterface.getNetworkInterfaces().asSequence()) {
    if (!device.isUp || device.name in interfaces || !device.name.matches(Regex("(ap|swlan|wlan)\\d+"))) continue
    val ip = device.interfaceAddresses.firstOrNull {
      it.address is Inet4Address && it.address.isSiteLocalAddress && it.broadcast != null &&
        it.networkPrefixLength > 0
    } ?: continue
    return PartyNetwork(PartyLan(ip.address, ip.networkPrefixLength.toInt()), false, null, device.name)
  }
  null
}.getOrNull()

/** ExoPlayer timelines are immutable. An unchanged cursor needs no queue traversal. */
internal class PartyQueueCursor {
  private var timeline: Any? = null
  private var position = -1
  fun changed(snapshot: Any, index: Int): Boolean {
    if (timeline === snapshot && position == index) return false
    timeline = snapshot
    position = index
    return true
  }
}

/** Owned by PlaybackService. JS hands over the page once, with private paths kept separate. */
internal class PartyHost(private val context: Context, private val player: () -> Player?) {
  companion object {
    @Volatile var current: PartyHost? = null
    /** What one YouTube Music cover may take: a 168 px image is about 10 KB. */
    private const val COVER_MS = 4000
    private const val COVER_BYTES = 2 * 1024 * 1024
  }

  private val notes = PartyNotifications(context)
  private val replies = java.util.concurrent.ConcurrentHashMap<String, java.util.concurrent.CompletableFuture<String>>()
  private var send: ((Map<String, String?>) -> Unit)? = null

  private fun deliver(post: GuestPost, session: PartyInbox): String? {
    val id = java.util.UUID.randomUUID().toString()
    val reply = java.util.concurrent.CompletableFuture<String>()
    return try {
      synchronized(this) {
        if (!active() || inbox !== session) return null
        replies[id] = reply
        if (post.query != null) send?.invoke(mapOf("action" to "search", "id" to id, "query" to post.query))
        else send?.invoke(mapOf("action" to "request", "id" to id, "token" to post.id, "guest" to post.guest, "name" to post.name))
      }
      reply.get(8, java.util.concurrent.TimeUnit.SECONDS)
    } catch (_: Exception) {
      null
    } finally {
      replies.remove(id)
    }
  }

  fun reply(id: String, json: String) { replies[id]?.complete(json) }
  @Synchronized fun publish(json: String) { if (active()) server?.publish(json) }
  @Synchronized fun notify(id: String, channel: String, line: String, approve: String, decline: String) {
    if (active()) notes.show(id, channel, line, approve, decline)
  }
  @Synchronized fun cancel(id: String) { notes.cancel(id) }
  @Synchronized fun decide(id: String, approve: Boolean) {
    send?.invoke(mapOf("action" to if (approve) "approve" else "decline", "id" to id))
  }

  private var inbox: PartyInbox? = null
  private val main = Handler(Looper.getMainLooper())
  private var server: PartyServer? = null
  private var covers: PartyCovers? = null
  private var lock: WifiManager.WifiLock? = null
  private var network: PartyNetwork? = null
  private var started = 0L
  private var paused: Long? = null
  private var worker: java.util.concurrent.ExecutorService? = null
  @Volatile private var queue: PartyQueue? = null
  private val tick = Runnable { refresh() }
  private val expire = Runnable { close() }

  @Synchronized fun active() = network != null

  @Synchronized fun start(address: String, page: String, expiredPage: String, catalogue: String, files: String, events: (Map<String, String?>) -> Unit): Map<String, Any> {
    check(current === this && !active())
    val binding = checkNotNull(partyNetwork(context))
    check(binding.lan.address.hostAddress == address)
    close()
    val privateFiles = JSONArray(files)
    val thumbs = mutableMapOf<String, String>()
    val byPath = mutableMapOf<String, String>()
    for (i in 0 until privateFiles.length()) {
      val file = privateFiles.getJSONObject(i)
      val id = file.getString("id")
      byPath[file.getString("path")] = id
      if (!file.isNull("thumb")) thumbs[id] = file.getString("thumb")
    }
    val wifi = context.applicationContext.getSystemService(WifiManager::class.java)
    val held = wifi.createWifiLock(WifiManager.WIFI_MODE_FULL_LOW_LATENCY, "Wave:party")
    held.acquire()
    lateinit var requests: PartyInbox
    requests = PartyInbox(byPath.values.toSet(), SystemClock::elapsedRealtime) { deliver(it, requests) }
    val images = PartyCovers(
      files = thumbs,
      address = requests::cover,
      read = { path -> PartyThumbnail.jpeg(File(path).readBytes()) },
      download = { url -> PartyThumbnail.jpeg(CoverDownload.fetchAllowed(url, COVER_MS, COVER_BYTES, ArtworkUris::isYtMusicCover)) },
    )
    val session = try {
      inbox = requests
      send = events
      PartyServer(binding.lan, page, catalogue, expiredPage, images, requests)
    } catch (failure: Exception) {
      held.release()
      images.close()
      throw failure
    }
    queue = PartyQueue(byPath, requests, images)
    worker = Executors.newSingleThreadExecutor()
    server = session
    covers = images
    network = binding
    lock = held
    started = SystemClock.elapsedRealtime()
    // A paused party accepts decisions with the screen off too.
    main.post { JsRuntime.ensureStarted(context, "party") }
    main.post(tick)
    return mapOf("code" to session.code, "port" to session.port)
  }

  /** Player events catch even songs that start and finish between network checks. */
  fun onPlayback(player: Player, events: Player.Events? = null) {
    if (queue == null) return
    if (events != null && !events.containsAny(
        Player.EVENT_IS_PLAYING_CHANGED, Player.EVENT_MEDIA_ITEM_TRANSITION,
        Player.EVENT_PLAYBACK_STATE_CHANGED, Player.EVENT_PLAYER_ERROR, Player.EVENT_TIMELINE_CHANGED,
      )) return
    synchronized(this) {
      if (player === this.player()) capture(player, null)
    }
  }

  @Synchronized private fun refresh() {
    val active = network ?: return
    val now = SystemClock.elapsedRealtime()
    val playback = player()
    paused = if (playback?.playWhenReady == true) null else paused ?: now
    if (now - started >= 6 * 60 * 60_000 || now - (paused ?: now) >= 30 * 60_000) {
      end()
      return
    }
    capture(playback, active)
    main.postDelayed(tick, 5000)
  }

  private fun capture(playback: Player?, checkNetwork: PartyNetwork?) {
    // Capture scalar playback evidence with the immutable timeline, never walk it here.
    val audible = playback?.isPlaying == true
    val finished = playback == null || playback.playerError != null ||
      playback.playbackState == Player.STATE_ENDED || playback.playbackState == Player.STATE_IDLE
    val timeline = playback?.currentTimeline ?: Timeline.EMPTY
    val index = playback?.currentMediaItemIndex ?: -1
    val snapshot = queue ?: return
    val destination = server ?: return
    worker?.execute {
      if (checkNetwork != null && checkNetwork != partyNetwork(context)) {
        main.post { if (destination === server) end() }
      } else {
        snapshot.update(timeline, index, audible, finished, destination::update)
      }
    }
  }

  @Synchronized fun end() {
    if (!active()) return
    main.removeCallbacks(tick)
    main.post { JsRuntime.release("party") }
    network = null
    server?.end()
    covers?.close()
    covers = null
    notes.clear()
    inbox = null
    send = null
    replies.values.forEach { it.cancel(false) }
    lock?.release()
    lock = null
    worker?.shutdownNow()
    worker = null
    queue = null
    paused = null
    main.postDelayed(expire, 120_000L)
  }

  @Synchronized fun close() {
    end()
    main.removeCallbacks(expire)
    server?.close()
    server = null
  }
}

/** A cursor can point at a song which only buffers, fails or is skipped. Only audio that
 * actually started qualifies, and a pause retains the same listen until it ends. */
internal class PartyPlayback {
  var playing: String? = null
    private set
  private var token: String? = null
  val played = mutableMapOf<String, Long>()

  fun observe(key: String?, id: String?, isPlaying: Boolean, finished: Boolean, now: Long): Boolean {
    val before = playing
    val expired = played.entries.removeAll { now - it.value >= 30 * 60_000 }
    if (key != before || finished) {
      token?.let { played[it] = now }
      playing = null
      token = null
    }
    if (key != null && isPlaying && !finished) {
      playing = key
      token = id
    }
    return expired || before != playing
  }
}

/** Only the session's worker reads the timeline and encodes guest state. Decision 11
 * allows queue titles, but only catalogue entries get a guest id and recent play status. Another
 * song that plays gets an id for its cover alone. */
internal class PartyQueue(
  private val ids: Map<String, String>,
  private val inbox: PartyInbox,
  private val covers: PartyCovers,
) {
  private var generation = 0L
  private val queuedStreams = mutableMapOf<String, String?>()
  private val cursor = PartyQueueCursor()
  private val audio = PartyPlayback()
  private var key: String? = null
  private var selected: JSONObject? = null
  private var upNext = JSONArray()

  fun update(timeline: Timeline, index: Int, audible: Boolean, finished: Boolean, publish: (String) -> Unit) {
    val version = inbox.generation
    // Searching for something unrelated never causes a Library-sized queue traversal.
    val moved = cursor.changed(timeline, index) ||
      (generation != version && queuedStreams.any { (track, token) -> inbox.stream(track) != token })
    generation = version
    if (moved) {
      queuedStreams.clear()
      val window = Timeline.Window()
      fun item(position: Int): JSONObject {
        val media = timeline.getWindow(position, window).mediaItem
        val uri = media.localConfiguration?.uri
        val id = if (uri?.scheme == "yt") {
          val track = uri.toString()
          inbox.stream(track).also { queuedStreams[track] = it }
        } else ids[uri?.path]
        return JSONObject().put("title", media.mediaMetadata.title?.toString().orEmpty()).put("id", id)
      }
      val current = if (index in 0 until timeline.windowCount) item(index) else null
      val media = if (current == null) null else window.mediaItem
      key = media?.mediaId
      val cover = covers.playing(key, media?.takeUnless { current?.has("id") == true }?.let(::artwork))
      selected = current?.put("cover", cover)
      upNext = JSONArray()
      for (i in index + 1 until timeline.windowCount) upNext.put(item(i))
    }
    val id = selected?.optString("id")?.takeIf { it.isNotEmpty() }
    val changed = audio.observe(key, id, audible, finished, System.currentTimeMillis())
    if (!moved && !changed) return
    val playing = if (audio.playing != null) selected else null
    publish(JSONObject().put("playing", playing).put("upNext", upNext)
      .put("played", JSONObject(audio.played as Map<*, *>)).toString())
  }

  /** The file or YouTube Music address the phone shows as [media]'s cover. */
  private fun artwork(media: MediaItem): String? =
    PlayerMediaItems.artworkPath(media.mediaMetadata)
      ?.takeIf { !PlayerMediaItems.isAddress(it) || ArtworkUris.isYtMusicCover(it) }
}
