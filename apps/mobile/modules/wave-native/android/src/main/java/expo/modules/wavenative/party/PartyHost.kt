package expo.modules.wavenative.party

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import java.io.ByteArrayOutputStream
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
    val info = context.applicationContext.getSystemService(WifiManager::class.java).connectionInfo
    val name = info?.ssid?.takeUnless { it == WifiManager.UNKNOWN_SSID }?.trim('"')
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

/** Owned by PlaybackService. JS hands over the page once, with private paths kept separate. */
internal class PartyHost(private val context: Context, private val player: () -> Player?) {
  companion object {
    @Volatile var current: PartyHost? = null
  }

  private val main = Handler(Looper.getMainLooper())
  private var server: PartyServer? = null
  private var lock: WifiManager.WifiLock? = null
  private var network: PartyNetwork? = null
  private var started = 0L
  private var paused: Long? = null
  private var ids = emptyMap<String, String>()
  private var previous: String? = null
  private val played = mutableMapOf<String, Long>()
  private val tick = Runnable { refresh() }
  private val expire = Runnable { close() }

  @Synchronized fun active() = network != null

  @Synchronized fun start(address: String, page: String, catalogue: String, files: String): Map<String, Any> {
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
    val mode = if (Build.VERSION.SDK_INT >= 29) WifiManager.WIFI_MODE_FULL_LOW_LATENCY
      else WifiManager.WIFI_MODE_FULL_HIGH_PERF
    val held = wifi.createWifiLock(mode, "Wave:party")
    held.acquire()
    val session = try {
      PartyServer(binding.lan, page, catalogue) { id -> thumbs[id]?.let(::thumbnail) }
    } catch (failure: Exception) {
      held.release()
      throw failure
    }
    ids = byPath
    server = session
    network = binding
    lock = held
    started = SystemClock.elapsedRealtime()
    main.post(tick)
    return mapOf("code" to session.code, "port" to session.port)
  }

  private fun thumbnail(path: String): ByteArray? = runCatching {
    val bitmap = BitmapFactory.decodeFile(path) ?: return null
    val small = Bitmap.createScaledBitmap(bitmap, 96, 96, true)
    if (bitmap !== small) bitmap.recycle()
    val output = ByteArrayOutputStream()
    small.compress(Bitmap.CompressFormat.JPEG, 80, output)
    small.recycle()
    output.toByteArray()
  }.getOrNull()

  @Synchronized private fun refresh() {
    val active = network ?: return
    val now = SystemClock.elapsedRealtime()
    val playback = player()
    paused = if (playback?.playWhenReady == true) null else paused ?: now
    if (now - started >= 6 * 60 * 60_000 || now - (paused ?: now) >= 30 * 60_000 ||
      active != partyNetwork(context)) {
      end()
      return
    }
    fun item(media: MediaItem): JSONObject {
      val token = ids[media.localConfiguration?.uri?.path]
      return JSONObject().put("title", media.mediaMetadata.title?.toString().orEmpty()).put("id", token)
    }
    val current = playback?.currentMediaItem?.let(::item)
    val token = current?.optString("id")?.takeIf { it.isNotEmpty() }
    if (token != previous) {
      previous?.let { played[it] = System.currentTimeMillis() }
      previous = token
    }
    val upNext = JSONArray()
    if (playback != null) {
      val first = playback.currentMediaItemIndex + 1
      for (i in first until playback.mediaItemCount) upNext.put(item(playback.getMediaItemAt(i)))
    }
    played.entries.removeAll { System.currentTimeMillis() - it.value > 30 * 60_000 }
    server?.update(JSONObject().put("playing", current).put("upNext", upNext)
      .put("played", JSONObject(played as Map<*, *>)).toString())
    main.postDelayed(tick, 5000)
  }

  @Synchronized fun end() {
    if (!active()) return
    main.removeCallbacks(tick)
    network = null
    server?.end()
    lock?.release()
    lock = null
    ids = emptyMap()
    previous = null
    played.clear()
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
