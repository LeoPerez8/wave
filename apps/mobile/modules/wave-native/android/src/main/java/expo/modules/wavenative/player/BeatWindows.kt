package expo.modules.wavenative.player

import android.os.Process
import android.os.SystemClock
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import expo.modules.kotlin.Promise
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.wavenative.log.WaveLog
import expo.modules.wavenative.normalize.BeatEdge
import expo.modules.wavenative.normalize.FileBeat
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

/** A reply from the Library store. It only replies for paths it owns. */
class BeatFile : Record {
  @Field val path: String = ""
  @Field val trackId: Double = 0.0
  @Field val sizeBytes: Double = 0.0
  @Field val modifiedAt: Double = 0.0
  @Field val tail: Boolean = false
  @Field val result: String? = null
  @Field val generation: Double = 0.0
}

/** Main looper selects the imminent pair. One low-priority worker handles both file
 * checks and decoding. A later pair invalidates work in flight without waiting for it. */
internal object BeatWindows {
  private val worker = Executors.newSingleThreadExecutor { run ->
    Thread({
      Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND)
      run.run()
    }, "Wave-beat-edges")
  }

  var request: ((Map<String, Any>) -> Unit)? = null
  @Volatile private var generation = 0L
  @Volatile private var outgoing: String? = null
  @Volatile private var incoming: String? = null
  @Volatile var tail: BeatEdge? = null
    private set
  @Volatile var head: BeatEdge? = null
    private set

  private fun path(item: MediaItem?) =
    item?.localConfiguration?.uri?.takeIf { it.scheme == "file" }?.path

  fun matches(a: MediaItem?, b: MediaItem) = path(a) == outgoing && path(b) == incoming

  @Synchronized fun clear() {
    generation++
    outgoing = null
    incoming = null
    tail = null
    head = null
  }

  @Synchronized fun prepare(player: Player) {
    val next = player.nextMediaItemIndex
    if (next !in 0 until player.mediaItemCount) return clear()
    val a = path(player.currentMediaItem)
    val b = path(player.getMediaItemAt(next))
    if (a == outgoing && b == incoming) return
    clear()
    val send = request ?: return
    outgoing = a
    incoming = b
    fun ask(path: String, tail: Boolean) = send(mapOf(
      "path" to path, "tail" to tail, "method" to BeatEdge.methodFor(path), "generation" to generation.toDouble(),
    ))
    if (a != null) ask(a, true)
    if (b != null) ask(b, false)
  }

  private fun obsolete(source: BeatFile) =
    generation != source.generation.toLong() || source.path != (if (source.tail) outgoing else incoming)

  fun resolve(source: BeatFile, promise: Promise) {
    worker.execute {
      val started = SystemClock.elapsedRealtime()
      val label = "file=${source.trackId.toLong()} window=${if (source.tail) "tail" else "head"}"
      val file = File(source.path)
      fun matches() = !obsolete(source) && file.isFile &&
        file.length() == source.sizeBytes.toLong() && file.lastModified() == source.modifiedAt.toLong()
      try {
        if (!matches()) return@execute promise.resolve(null)
        if (source.result == BeatEdge.FAILED) {
          WaveLog.i("SmartCrossfade", "$label failed before")
          return@execute promise.resolve(null)
        }
        val edge = source.result?.let(::decode) ?: FileBeat.measure(source.path, source.tail) { obsolete(source) }
        if (edge == null || !matches()) {
          WaveLog.i("SmartCrossfade", "$label unavailable in ${SystemClock.elapsedRealtime() - started} ms")
          return@execute promise.resolve(if (edge == null && matches()) BeatEdge.FAILED else null)
        }
        synchronized(this) {
          if (!obsolete(source)) {
            if (source.tail) tail = edge else head = edge
          }
        }
        val result = JSONObject().put("trimMs", edge.trimMs).put("beatMs", edge.beatMs)
          .put("periodMs", edge.periodMs).put("confidence", edge.confidence).toString()
        WaveLog.i("SmartCrossfade", "$label cached=${source.result != null} $result in ${SystemClock.elapsedRealtime() - started} ms")
        promise.resolve(if (result == source.result) null else result)
      } catch (e: Exception) {
        WaveLog.w("SmartCrossfade", "$label ${e.javaClass.simpleName} in ${SystemClock.elapsedRealtime() - started} ms")
        promise.resolve(if (matches() && FileBeat.lasting(e, file)) BeatEdge.FAILED else null)
      }
    }
  }

  private fun decode(text: String): BeatEdge? = runCatching {
    val value = JSONObject(text)
    fun number(key: String) = value.optDouble(key).takeIf { it.isFinite() }
    BeatEdge(number("trimMs"), number("beatMs"), number("periodMs"), value.getDouble("confidence"))
  }.getOrNull()
}
