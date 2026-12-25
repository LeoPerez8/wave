package expo.modules.wavenative.download

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener

class DownloadsModule : Module() {
  private val context: Context get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val downloads: AndroidDownloads get() = AndroidDownloads.get(context)
  private var detachDownloads: (() -> Unit)? = null

  override fun definition() = ModuleDefinition {
    Name("WaveDownloads")
    Events("onJobsChanged")
    OnCreate { detachDownloads = downloads.subscribe { sendEvent("onJobsChanged", emptyMap<String, Any>()) } }
    OnDestroy { detachDownloads?.invoke(); detachDownloads = null }

    // [origin] is Core's `DownloadOrigin` (the playlist, album or mix that asked), null for a song on its own.
    AsyncFunction("enqueueJob") Coroutine { song: Map<String, Any?>, equivalentId: String?, source: String?, origin: Map<String, Any?>? ->
      withContext(Dispatchers.IO) {
        val id = downloads.jobs.enqueue(song, equivalentId, source = source, origin = origin)
        downloads.changed(); downloads.requestService(); id
      }
    }
    // Many songs at once (an album, a playlist, a replacement run), in one journal write: each
    // request is `enqueueJob`'s arguments as an object. JSON, as a song's nulls sit a level deeper.
    AsyncFunction("enqueueJobs") Coroutine { requests: String ->
      withContext(Dispatchers.IO) {
        @Suppress("UNCHECKED_CAST")
        val asked = (fromJson(JSONTokener(requests).nextValue()) as? List<Map<String, Any?>> ?: emptyList()).map { request ->
          DurableDownloads.Request(
            song = request["song"] as Map<String, Any?>,
            equivalentId = request["equivalentId"] as String?,
            source = request["source"] as String?,
            origin = request["origin"] as Map<String, Any?>?,
            // The owner asked (Core's `requestRunsWhilePaused`): it downloads while downloads are paused.
            release = request["release"] == true,
            // A list's Download (Core's `requestResumesGroup`): it resumes the list's paused group.
            resumesGroup = request["resumesGroup"] == true,
          )
        }
        val ids = downloads.jobs.enqueueAll(asked)
        if (ids.isNotEmpty()) { downloads.changed(); downloads.requestService() }
        ids
      }
    }
    AsyncFunction("jobsSnapshot") Coroutine { -> withContext(Dispatchers.IO) { downloads.jobs.snapshot() } }
    // What changed since the revision JS last saw: the rows follow a big queue without copying it whole.
    AsyncFunction("jobsChangedSince") Coroutine { revision: Double ->
      withContext(Dispatchers.IO) { downloads.jobs.changesSince(revision.toLong()).toMap() }
    }
    AsyncFunction("forgetCompletedJob") Coroutine { id: String, generation: Double ->
      withContext(Dispatchers.IO) {
        downloads.jobs.forgetCompleted(id, generation.toLong()).also { if (it) downloads.changed() }
      }
    }
    AsyncFunction("resumeJobs") Coroutine { -> withContext(Dispatchers.IO) { downloads.requestService() } }
    AsyncFunction("claimDecision") Coroutine { id: String -> withContext(Dispatchers.IO) { downloads.jobs.claim(id) } }
    AsyncFunction("renewDecision") Coroutine { id: String, generation: Double, token: String ->
      withContext(Dispatchers.IO) { downloads.jobs.renew(id, generation.toLong(), token) }
    }
    // The payload comes as JSON: Expo can't convert a null inside a nested object (a tag or a
    // song's duration), and the answer would never reach the journal.
    AsyncFunction("submitDecision") Coroutine { id: String, generation: Double, token: String, decision: String, payload: String ->
      withContext(Dispatchers.IO) {
        @Suppress("UNCHECKED_CAST")
        val answer = fromJson(JSONTokener(payload).nextValue()) as? Map<String, Any?> ?: return@withContext false
        downloads.jobs.submit(id, generation.toLong(), token, decision, answer).also { downloads.changed() }
      }
    }
    AsyncFunction("refreshDownloadPolicy") Coroutine { roots: List<String>, excluded: List<String> ->
      withContext(Dispatchers.IO) { downloads.jobs.refreshPolicy(roots, excluded) }
    }
    // While YouTube limits downloads (Core's `ytThrottle`): YouTube's jobs wait until [until] (epoch ms).
    AsyncFunction("pauseYoutube") Coroutine { until: Double, level: Double ->
      withContext(Dispatchers.IO) { downloads.pauseYoutube(until.toLong(), level.toLong()) }
    }
    // The pause kept across restarts, or null: what JS's throttle starts from.
    AsyncFunction("youtubePause") Coroutine { ->
      withContext(Dispatchers.IO) { downloads.jobs.youtubePause()?.let { mapOf("until" to it.until.toDouble(), "level" to it.level.toDouble()) } }
    }
    // The run for the download notification (Core's `downloadRunNotice`), about once a second; null with none.
    Function("showDownloadRun") { notice: Map<String, Any?>? -> downloads.runNotice = DownloadRunNotice.of(notice) }
    AsyncFunction("cancelJob") Coroutine { id: String -> withContext(Dispatchers.IO) { downloads.cancel(id) } }
    // Settings › Downloads' Pause and Resume, the same as the notification's (#1474).
    AsyncFunction("pauseDownloads") Coroutine { -> withContext(Dispatchers.IO) { downloads.pauseAll() } }
    AsyncFunction("resumeDownloads") Coroutine { -> withContext(Dispatchers.IO) { downloads.resumeAll() } }
    // Cancel All, for the songs [ids] the alert counted (Core's `downloadsToCancelAll`). What it took, or null.
    AsyncFunction("cancelAllDownloads") Coroutine { ids: List<String> -> withContext(Dispatchers.IO) { downloads.cancelAll(ids)?.toMap() } }
    // Cancel on a song or a list, for the requests [videoIds]. What it took, or null.
    AsyncFunction("cancelDownloadRequests") Coroutine { videoIds: List<String> -> withContext(Dispatchers.IO) { downloads.cancelRequests(videoIds)?.toMap() } }
    // Settings › Downloads' Clear All and Remove, for the failed jobs [ids]. What it took, or null.
    AsyncFunction("clearFailedDownloads") Coroutine { ids: List<String> -> withContext(Dispatchers.IO) { downloads.clearFailed(ids)?.toMap() } }
    // Undo of any of them (#2831), but for the jobs [leave]: how many came back, null when it can't be undone.
    AsyncFunction("restoreDownloads") Coroutine { token: String, leave: List<String> ->
      withContext(Dispatchers.IO) { downloads.restore(token, leave) }
    }
    // Whether the owner paused downloads, read without the journal's lock.
    Function("downloadsPaused") { downloads.jobs.ownerPaused() }
    AsyncFunction("pauseDownloadGroup") Coroutine { key: String -> withContext(Dispatchers.IO) { downloads.pauseGroup(key) } }
    AsyncFunction("resumeDownloadGroup") Coroutine { key: String -> withContext(Dispatchers.IO) { downloads.resumeGroup(key) } }
    Function("pausedDownloadGroups") { downloads.jobs.pausedGroups().toList() }
    // Download only on Wi-Fi (#1502): the synced switch, kept in the journal for the service.
    AsyncFunction("setDownloadWifiOnly") Coroutine { on: Boolean -> withContext(Dispatchers.IO) { downloads.setWifiOnly(on) } }
    // Settings › Downloads' drag: the waiting jobs [ids] start in this order (Core's `moveQueuedJobs`).
    AsyncFunction("moveQueuedJobs") Coroutine { ids: List<String> -> withContext(Dispatchers.IO) { downloads.jobs.moveQueued(ids); downloads.changed() } }
  }

  /** JSON as Expo hands JS values over: maps, lists, strings, booleans, numbers as Double and nulls. */
  private fun fromJson(value: Any?): Any? = when (value) {
    is JSONObject -> LinkedHashMap<String, Any?>().apply { for (key in value.keys()) put(key, fromJson(value.get(key))) }
    is JSONArray -> List(value.length()) { fromJson(value.get(it)) }
    is Number -> value.toDouble()
    JSONObject.NULL -> null
    else -> value
  }
}
