package expo.modules.wavenative.download

import expo.modules.wavenative.files.FileDigest
import expo.modules.wavenative.files.SongFiles
import expo.modules.wavenative.log.LogUnits
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.util.UUID

interface DurableTransfer {
  fun receive(id: String, candidate: Map<String, Any?>, source: File, durationMs: Long, progress: (Long, Long, Long?) -> Unit): Map<String, Any?>
  fun cancel(id: String)
}

interface DurablePublication {
  /**
   * Writes [tags] into [source]. Returns the file's SHA-256 (lowercase hex) as the writer wrote
   * it, taken while writing every byte (#455), or null when it didn't write every byte: the
   * journal reads the file for it then.
   */
  fun tag(source: File, tags: Map<String, Any?>): String?
  fun index(file: File): Map<String, Any?>
}

/**
 * A process-owned journal. Bridge replies are leased decisions, never the queue's owner.
 *
 * Downloads resume a verified YouTube stream from its part file. JS supplies Core's
 * (`failurePlan`). The journal only carries it out, with its own counts and deadlines. Each job has
 * [JOB_MS] until its file is downloaded, charged only while the download work runs ([BudgetClock]).
 *
 * Every failure keeps what actually went wrong as the job's `cause` (an exception's class and
 * message, or what JS reported with its answer) and writes it to [log]. The reason stays one
 * of Core's failures; `storage` only for a real storage problem (`DownloadFiles.storageProblem`).
 *
 * Up to [slots] songs download at once, in the order they were asked for; the next one starts as
 * one of them frees its slot. A song that waits (for a pause before trying
 * again, or for JS's answer longer than [DECISION_WAIT_MS]) doesn't hold a slot, so it never
 * holds up the songs behind it; at most twice [slots] are started at once all the same. Saving to
 * the Library goes one song at a time: the publish and import decisions, and publication itself.
 *
 * The journal is written in small, coalesced writes (#452): the changes of a second share one
 * write ([WRITE_MS]), which appends only what changed to a log beside a snapshot ([JournalStore]),
 * so a big queue's tags and lyrics aren't rewritten on every change. See "Persistence" below.
 *
 * Download only on Wi-Fi (#1502; Core's `downloadWaitsForWifi`, which [wifiHeld] mirrors): while
 * it's on ([setWifiOnly]) and the network is metered ([setNetwork]), the songs not downloaded yet
 * wait in line, uncharged, and readers see each marked `waitingForWifi`. Both are kept in the
 * journal, so the wait survives closing Wave and a restart.
 */
class DurableDownloads(
  private val journal: File,
  private val clock: () -> Long = System::currentTimeMillis,
  private val log: (String) -> Unit = {},
  /** News rather than trouble (a transfer that finished, its speed); [log] unless told otherwise. */
  private val note: (String) -> Unit = log,
  private val slots: Int = SLOTS,
  /**
   * Whether jobs' budgets are charged from the start. The app's journal, opened as Wave starts and
   * before its download service does, passes false: its clock waits for [startWork].
   */
  budgetRunning: Boolean = true,
  /**
   * Runs a write that waits for [WRITE_MS] to pass ([persist]) after the delay it's given, on
   * another thread. Without one, the deadline thread's [expire] writes it.
   */
  private val later: ((delayMs: Long, run: () -> Unit) -> Unit)? = null,
) {
  private val jobs = LinkedHashMap<String, MutableMap<String, Any?>>()
  private var policy = mutableMapOf<String, Any?>("roots" to emptyList<String>(), "excluded" to emptyList<String>(), "revision" to 0L)
  @Volatile private var stopped = false
  /** How the last job to end did (cancelled, failed, imported): why the service goes idle ([idleStop]). */
  @Volatile private var lastEnd: String? = null
  /** The jobs a worker is on (under the lock), so no job's step ever runs twice at once. */
  private val running = HashSet<String>()
  /** Why the journal ended a job's transfer (out of time, silence), for the attempt's line when its worker returns. */
  private val endings = HashMap<String, String>()
  /** The transfers under way, which [stopWork] cancels without the lock. */
  private val transfers = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
  /**
   * What readers see, copied whenever the journal changes (transfer progress about once a second,
   * [PROGRESS_SHOW_MS]), each job with the revision it last changed at ([changesSince]). The
   * notification reads it on the main thread without waiting for the lock.
   */
  @Volatile private var view = JournalView(emptyList(), 0L, 0L)
  /** The pause on YouTube downloads as readers see it ([youtubePause]). */
  @Volatile private var pauseView: YoutubePause? = null
  /** The owner's pause ([pauseAll]) as readers see it, read without the lock. */
  @Volatile private var ownerPauseView = false
  /** The playlists, albums and other groups the owner paused on their own ([pauseGroup]; Core's `downloadGroupKey`). */
  @Volatile private var pausedGroupsView: Set<String> = emptySet()
  /** The jobs asked for again while the owner paused ([Request.release]), which download anyway. */
  @Volatile private var releasedView: Set<String> = emptySet()
  /** Download only on Wi-Fi ([setWifiOnly]): on unless the owner turned it off. Read without the lock. */
  @Volatile private var wifiOnlyView = true
  /** The network is metered ([setNetwork]), as last told. Read without the lock. */
  @Volatile private var meteredView = false
  private val published get() = view.jobs
  /** What jobs' budgets are charged on ([budgetNow]). */
  private val budget: BudgetClock
  /**
   * What [budget] showed when the journal was last written. While jobs are charged, [expire]
   * writes it again every [BUDGET_WRITE_MS], so a process killed without warning is forgiven no
   * more than that of their time.
   */
  private var budgetWrittenAt = 0L

  /** The journal's files: a snapshot and a log of what changed since ([JournalStore]). */
  private val store = JournalStore(journal)

  init {
    val saved = store.load()
    budget = BudgetClock(clock, (saved?.get("budgetClock") as? Number)?.toLong(), running = budgetRunning)
    if (saved != null) {
      for ((id, job) in saved.map("jobs")) {
        @Suppress("UNCHECKED_CAST")
        val record = job as Map<String, Any?>
        // What readers were shown ([readerCopy]), never the job's own state.
        jobs[id] = record.toMutableMap().apply { remove(WAITING_FOR_WIFI) }
      }
      policy = saved.map("libraryPolicy").toMutableMap()
      policy.map(YOUTUBE_PAUSE).takeIf { it.isNotEmpty() }?.let { pauseView = YoutubePause(it.number("until"), it.number("level")) }
      // Imported and cancelled jobs have nothing left to show; a failure keeps Retry until it's
      // retried or cleared (Settings › Downloads cancels it). The app cancels one that settled
      // another way (the song reached the Library) at launch, so failures don't pile up here.
      carryForgottenReplacements()
      jobs.values.removeAll { it["phase"] == "cancelled" || it["acknowledged"] == true }
      // Invalidate the old decision before admitting any work. JS rechecks permission and
      // recording identity when it prepares a queued job. Never reuse another source's bytes.
      for (job in jobs.values) {
        for (key in LEGACY_FIELDS) job.remove(key)
        if (job["phase"] in TERMINAL || job["phase"] == "completed") continue
        if (job["source"] != YOUTUBE) {
          job["generation"] = job.number("generation") + 1
          job.remove("token")
          if ((job["id"] as String).startsWith("upgrade:")) {
            // A rename may have completed just before the crash. Only finish indexing when
            // the exact tagged copy is already in place. Never retry a replacement rename.
            val final = (job["finalPath"] as? String)?.let(::File)
            val moved = final != null && final.isFile && job["phase"] == "publishing" &&
              job["targetPath"] == final.path && runCatching { digest(final) == job["digest"] }.getOrDefault(false)
            // Preserve ambiguous staged copies even after cancelled rows are pruned on reopen.
            val staged = listOf("publishSource", "outputPath", "sourcePath").mapNotNull { job.remove(it) as? String }
            if (staged.isNotEmpty()) policy[RECOVERY_PARTS] = (policy.strings(RECOVERY_PARTS) + staged).distinct()
            if (!moved) transition(job, "cancelled")
          } else if (job["phase"] in NOT_DOWNLOADED) {
            for (key in listOf("sourcePath", "targetPath", "failurePlan", "received", "total", "video")) job.remove(key)
            job["attempts"] = 0L
            setSource(job)
            transition(job, "queued")
          }
        } else if (job["phase"] == "transferring" || job["phase"] == "prepared") {
          // Permission, download folder and recording matches may all change while Wave is
          // closed. Preserve the retry budget and part until a fresh prepare names the stream.
          job["resumeVideo"] = job["video"] ?: job.map("song")["videoId"]
          job["generation"] = job.number("generation") + 1
          job["phase"] = "preparing"
          job.remove("token")
          job["decisionAttempts"] = 0L
        }
      }
      // Nothing of theirs runs any more: they wait, at the front of the line, until the queue
      // takes each up again (its next step, or JS's decision), and aren't counted downloading.
      for (job in jobs.values) if (job["phase"] in ACQUIRING) job["resumed"] = true
      loadOwnerPause()
      loadWifi()
      sweepParts()
      // A full disk mustn't stop Wave or the download service from opening the journal: the
      // jobs stay in memory (and readable), and the next change that can be written saves them.
      try { persistNow() } catch (_: java.io.IOException) {}
    }
  }

  /**
   * Deletes the part files no job holds in the folders its started jobs download to: a step the
   * last write didn't record (a transfer started within [WRITE_MS] of a crash) may have left one.
   * Only Wave's own part files (`.wave-<uuid>.part.<ext>`, [DownloadFiles.partFileFor]); nothing
   * runs while the journal opens, so none is in use.
   */
  private fun sweepParts() {
    // By name: each job's part file name is its own, while a folder can be reached by several
    // spellings (shared storage ignores case: `Music/Eden` is `Music/EDEN`), so its path can't tell (#1597).
    val held = policy.strings(RECOVERY_PARTS).map { File(it).name }.toSet() + jobs.values.flatMap { job -> listOf("sourcePath", "outputPath", "publishSource", "finalPath").mapNotNull { (job[it] as? String)?.let(::File)?.name } }.toSet()
    val folders = jobs.values.filter { it["phase"] != "queued" && pending(it) }
      .mapNotNull { it["targetPath"] as? String }
      .mapNotNull { File(it).parentFile }.toSet()
    for (folder in folders) {
      folder.listFiles { file -> DownloadFiles.isWavePartFile(file) && file.name !in held }?.forEach { it.delete() }
    }
  }

  fun snapshot(): List<Map<String, Any?>> = published

  /** The journal's revision: it moves whenever a job readers see changes, or the jobs' order. */
  val revision: Long get() = view.revision

  /**
   * What changed since [revision], a revision this journal gave the reader before (0, or one from
   * another process, for everything): each job changed since, as it is now, and the jobs' ids in
   * order when the order changed (a job added, retried to the end or forgotten). The reader keeps
   * the rest, so a big queue isn't copied whole for every bit of progress.
   */
  fun changesSince(revision: Long): JournalChanges {
    val current = view
    val since = if (revision > current.revision) 0L else revision
    return JournalChanges(
      revision = current.revision,
      jobs = current.entries.filter { it.revision > since }.map { it.job },
      ids = if (current.orderRevision > since) current.jobs.map { it["id"] as String } else null,
    )
  }

  /**
   * Core found that this imported job's song no longer has a Library file. A
   * stale Library read cannot forget a job retried since its snapshot. The
   * saved file may still exist outside the Library; forgetting never deletes it.
   */
  @Synchronized fun forgetCompleted(id: String, generation: Long): Boolean {
    val job = jobs[id] ?: return false
    if (job.number("generation") != generation || job["phase"] != "completed" ||
      job["acknowledged"] != true || job["importFailure"] != null || job["saved"] == null) return false
    jobs.remove(id)
    persist()
    return true
  }

  /**
   * Asks for [song], from the [source] Core decided for it (null when there's none, which the
   * prepare decision then reports). A Retry takes the source decided again.
   *
   * [origin] is the playlist, album or Discover mix whose Download asked for it (`kind`, `id`,
   * `name`; Core's `DownloadOrigin`), null for a song asked for on its own. A job keeps the first
   * origin it was asked from; asked again after it ended, it takes the new one, or keeps its own
   * when asked with none (Settings › Downloads' Retry).
   *
   * The journal is written before it returns, so a crash loses no song asked for. Many songs at
   * once go through [enqueueAll]: one write for them all.
   */
  @Synchronized fun enqueue(song: Map<String, Any?>, equivalentId: String?, source: String? = null, origin: Map<String, Any?>? = null): String =
    add(Request(song, equivalentId, source, origin)).also { persistNow() }

  /** One song asked for: [enqueue]'s arguments. */
  data class Request(
    val song: Map<String, Any?>,
    val equivalentId: String?,
    val source: String? = null,
    val origin: Map<String, Any?>? = null,
    /**
     * The owner asked for it (a song's Download, a list's, a star: Core's `requestRunsWhilePaused`):
     * while downloads are paused it downloads anyway, and the rest stays paused.
     */
    val release: Boolean = false,
    /** A list's Download (Core's `requestResumesGroup`): it resumes [origin]'s group (Songs with none) if it's paused. */
    val resumesGroup: Boolean = false,
  )

  /** [enqueue] for each of [requests], in order, written in one write; the jobs' ids. */
  @Synchronized fun enqueueAll(requests: List<Request>): List<String> {
    if (requests.isEmpty()) return emptyList()
    return requests.map(::add).also { persistNow() }
  }

  private fun add(request: Request): String {
    val id = addJob(request)
    val group = groupKey(request.origin)
    // A list with no origin (Settings › Wave Account's Download All) resumes Songs, as Core's `downloadRequested` does.
    if (request.resumesGroup && group in pausedGroupsView) {
      pausedGroupsView = pausedGroupsView - group
      savePause()
    }
    if (request.release && anyPause() && id !in releasedView) {
      releasedView = releasedView + id
      savePause()
    }
    return id
  }

  private fun addJob(request: Request): String {
    val (song, equivalentId, source, origin) = request
    val id = song["videoId"] as String
    val existing = jobs.values.firstOrNull { it["id"] == id || it.maps("aliases").any { alias -> alias["videoId"] == id } }
      ?: equivalentId?.let { jobs[it] }?.takeIf { it["phase"] !in TERMINAL && it["importFailure"] == null }
    if (existing != null) {
      // Its saved file is gone: deleted from the Library, or a failed replacement's new file removed.
      val savedGone = existing["saved"] != null && !(existing.map("saved")["path"] as? String)?.let { File(it).isFile }.orFalse()
      val deletedCompletion = existing["acknowledged"] == true && savedGone
      if (existing["phase"] == "failed" || existing["phase"] == "cancelled" || existing["importFailure"] != null || deletedCompletion) {
        existing["generation"] = existing.number("generation") + 1
        existing.remove("token"); existing.remove("reason"); existing.remove("importFailure"); existing.remove("cause")
        existing.remove("video")
        // Played while it waited for Wi-Fi by an older build: that flag no longer releases it.
        existing.remove(PLAY_NOW)
        // Asked for again: it waits behind what's already queued.
        val key = existing["id"] as String
        jobs.remove(key); jobs[key] = existing
        if (origin != null) existing["origin"] = clean(origin)
        existing["decisionAttempts"] = 0L; startBudget(existing)
        // Retried, it joins the run under way, or starts one.
        for (key in listOf("replacementRun", RUN_REPLACED, RUN_KEPT, RUN_CANCELLED)) existing.remove(key)
        joinRun(existing)
        if (savedGone) {
          for (key in listOf("saved", "acknowledged", "replaces") + PUBLICATION_KEYS) existing.remove(key)
        }
        if (existing["saved"] != null) existing["phase"] = "completed"
        else if (fileStands(existing)) {
          existing["phase"] = "awaitingPublication"; existing["publicationAttempts"] = 0L
        } else {
          if (existing["resumeVideo"] == null) cleanup(existing)
          for (key in PUBLICATION_KEYS + "replaces") existing.remove(key)
          existing["phase"] = "queued"; existing["attempts"] = 0L; existing.remove("refusals")
          setSource(existing)
        }
      } else if (existing.map("song")["videoId"] != id && existing.maps("aliases").none { it["videoId"] == id }) {
        existing["aliases"] = existing.maps("aliases") + clean(song)
      }
      return existing["id"] as String
    }
    jobs[id] = mutableMapOf(
      "id" to id, "song" to clean(song), "generation" to 1L, "phase" to "queued", "policy" to YOUTUBE_M4A,
      "createdAt" to clock(), "decisionAttempts" to 0L,
      "aliases" to emptyList<Map<String, Any?>>(), "attempts" to 0L,
    )
    setSource(jobs.getValue(id))
    if (origin != null) jobs.getValue(id)["origin"] = clean(origin)
    joinRun(jobs.getValue(id))
    return id
  }

  /** [job]'s file is in the Library folder and still this download's: one replaced since downloads again. */
  private fun fileStands(job: Map<String, Any?>) =
    (job["finalPath"] as? String)?.let { File(it).isFile && digest(File(it)) == job["digest"] }.orFalse()

  @Synchronized fun claim(id: String): Map<String, Any?>? {
    val job = jobs[id] ?: return null
    if (job["phase"] !in DECISIONS || job["token"] != null || job["acknowledged"] == true || job["importFailure"] != null || job.number("retryAt") > clock()) return null
    if (ownerHeld(job) || wifiHeld(job) || youtubeHeld(job)) return null
    if (job["phase"] == "completed" && id.startsWith("upgrade:") && job["source"] != YOUTUBE) {
      // A successful rename is not proof that the same file still occupies the saved path.
      val path = job.map("saved")["path"] as? String
      if (path == null || path != job["finalPath"] ||
        !runCatching { File(path).isFile && digest(File(path)) == job["digest"] }.getOrDefault(false)) {
        job.remove("cause")
        importFailed(job, "failed", null)
        persist()
        return null
      }
    }
    // Songs join the Library one at a time: the next is offered once the one before is imported.
    if (job["phase"] == "awaitingPublication" && jobs.values.any { it !== job && saving(it) }) return null
    if (outOfTime(job)) { fail(job, "timedOut", "Out of time before the ${DECISIONS[job["phase"]]} decision"); persist(); return null }
    job["decisionAttempts"] = job.number("decisionAttempts") + 1
    // JS takes it up: a song started before Wave was killed is downloading again.
    job.remove("resumed")
    job["token"] = UUID.randomUUID().toString()
    job["leaseUntil"] = clock() + minOf(LEASE_MS, budgetLeft(job))
    persist()
    return job.toMap() + ("decision" to DECISIONS[job["phase"]])
  }

  /**
   * JS is still working on its decision (waiting for the YouTube Music search allowance, say):
   * the lease runs another [LEASE_MS], never past the job's deadline. False once it ran out or
   * went to another claim, as [submit] would be.
   */
  @Synchronized fun renew(id: String, generation: Long, token: String): Boolean {
    val job = jobs[id] ?: return false
    if (job.number("generation") != generation || job["token"] != token || job.number("leaseUntil") < clock()) return false
    job["leaseUntil"] = clock() + minOf(LEASE_MS, budgetLeft(job))
    persist()
    return true
  }

  @Synchronized fun submit(id: String, generation: Long, token: String, decision: String, payload: Map<String, Any?>): Boolean {
    val job = jobs[id] ?: return false
    if (job.number("generation") != generation || job["token"] != token || job.number("leaseUntil") < clock() || DECISIONS[job["phase"]] != decision) return false
    if (payload["failure"] != null) {
      val reason = payload["failure"] as String
      // What JS saw go wrong; a failure it decided on (no folder, no source) comes without one.
      val cause = payload["cause"] as? String
      if (decision == "prepare") keepPlans(job, payload)
      if (decision == "import" && reason != "noFolder") {
        job.remove("token")
        job["retryAt"] = clock() + 2_000L
        if (cause != null) recordCause(job, reason, cause)
        if (job.number("decisionAttempts") >= MAX_DECISIONS) importFailed(job, reason, cause)
      } else if (decision == "prepare" && reason in plan(job).strings("retry") && job.number("decisionAttempts") < MAX_DECISIONS) {
        // Searching reconnects the saved session; a dropped connection gets a few spaced retries.
        job.remove("token")
        job["retryAt"] = clock() + 5_000L * job.number("decisionAttempts")
        if (cause != null) recordCause(job, reason, cause)
      } else fail(job, reason, cause)
      persist(); return true
    }
    when (decision) {
      "prepare" -> {
        val target = (payload["targetPath"] as? String)?.let(::File)
        keepPlans(job, payload)
        if (target == null || !target.extension.equals("m4a", true)) {
          fail(job, exhausted(job)); persist(); return true
        }
        setSource(job)
        job["tags"] = clean(payload.map("tags")); job["targetPath"] = target.path
        // RangeDownload checks the overlapping bytes too, before appending to this file.
        val previous = job.remove("resumeVideo")
        if (previous == null || previous != (job["video"] ?: job.map("song")["videoId"]) || job["sourcePath"] == null) {
          job["sourcePath"] = DownloadFiles.partFileFor(target, "$id-$generation").path
        }
        transition(job, "prepared")
      }
      "confirm" -> {
        if (payload["receiptId"] != job["receiptId"]) return false
        if (payload["acceptable"] == true) transition(job, "tagging")
        // JS says why it turned the audio down (YouTube's length check), as the failure's cause.
        else plan(job)["rejected"]?.let { fail(job, it as String, payload["cause"] as? String) } ?: retryStream(job)
      }
      "publish" -> {
        if (payload.number("revision") != policy.number("revision")) { job.remove("token"); persist(); return false }
        val target = File(payload["targetPath"] as String)
        if (!included(target)) fail(job, "noFolder")
        else {
          job["targetPath"] = target.path; job["policyRevision"] = policy.number("revision")
          // A quality replacement's new file takes the old one's very path (Core's
          // `qualityReplacementTarget`): only ever the target itself.
          if (payload["replaces"] == target.path) job["replaces"] = target.path else job.remove("replaces")
          transition(job, "publishing")
        }
      }
      "import" -> {
        if (payload["path"] != job.map("saved")["path"] || !included(File(payload["path"] as String))) return false
        job["acknowledged"] = true; job.remove("token"); lastEnd = "imported"
        replacementEnded(job)
      }
      else -> return false
    }
    persist(); return true
  }

  @Synchronized fun refreshPolicy(roots: List<String>, excluded: List<String>): Long {
    if (policy["roots"] != roots || policy["excluded"] != excluded) {
      val pause = policy[YOUTUBE_PAUSE]
      val ownerPause = policy[OWNER_PAUSE]
      val recovery = policy[RECOVERY_PARTS]
      val wifi = policy[WIFI]
      policy = mutableMapOf("roots" to roots.toList(), "excluded" to excluded.toList(), "revision" to policy.number("revision") + 1)
      if (pause != null) policy[YOUTUBE_PAUSE] = pause
      if (ownerPause != null) policy[OWNER_PAUSE] = ownerPause
      if (wifi != null) policy[WIFI] = wifi
      if (recovery != null) policy[RECOVERY_PARTS] = recovery
      persist()
    }
    return policy.number("revision")
  }

  /** A pause on YouTube downloads while YouTube limits them: until when (epoch ms), and the burst it came from. */
  data class YoutubePause(val until: Long, val level: Long)

  /**
   * Pauses YouTube downloads until [until], as JS decided from the journal's `refusedAt` and
   * `servedAt` marks (Core's `ytThrottle`), with the backoff [level] it's at, kept across
   * restarts. Until then no YouTube transfer starts and the songs waiting for one leave their
   * slots free; their budget isn't charged for the pause, and a new pause gives back the
   * refusals they counted ([refused]). A pause already over (a download that worked, which
   * resets the [level]) only keeps the level.
   */
  @Synchronized fun pauseYoutube(until: Long, level: Long) {
    val before = policy.map(YOUTUBE_PAUSE)
    val starts = until > clock() && before.number("until") <= clock()
    val budgetAt = if (starts) budgetNow() else before["budgetAt"]
    policy[YOUTUBE_PAUSE] = listOfNotNull("until" to until, "level" to level, budgetAt?.let { "budgetAt" to it }).toMap()
    if (until > before.number("until") && until > clock()) {
      // The pause holds them now: each goes again, with every try, as soon as it ends.
      for (job in jobs.values) if (job["source"] == YOUTUBE && job["phase"] !in TERMINAL) {
        job.remove("refusals")
        if (job["phase"] == "prepared") job.remove("retryAt")
      }
    }
    pauseView = YoutubePause(until, level)
    persist()
  }

  /**
   * The pause on YouTube downloads as the journal keeps it ([pauseYoutube]), even once it's over:
   * its backoff level is what JS's throttle starts from after a restart (Core's
   * `ytThrottleRestored`). Null when there never was one. Read without the journal's lock.
   */
  fun youtubePause(): YoutubePause? = pauseView

  /** The pause on YouTube downloads while it's on ([youtubePause]); null when YouTube isn't paused now. */
  fun youtubePausedNow(): YoutubePause? = pauseView?.takeIf { it.until > clock() }

  private fun youtubePaused() = policy.map(YOUTUBE_PAUSE).number("until") > clock()

  /** A YouTube song waiting for its transfer while YouTube is paused: it neither starts nor holds a slot. */
  private fun youtubeHeld(job: Map<String, Any?>) = job["source"] == YOUTUBE && (job["phase"] == "prepared" || job["phase"] == "preparing" && job["resumeVideo"] != null) && youtubePaused()

  /**
   * Once a pause is over, gives YouTube's jobs back the budget its time charged them: the
   * deadline moves on by the pause. Run before the journal checks deadlines or starts work.
   */
  private fun endYoutubePause() {
    val pause = policy.map(YOUTUBE_PAUSE)
    val budgetAt = pause["budgetAt"] as? Number ?: return
    if (pause.number("until") > clock()) return
    val paused = budgetNow() - budgetAt.toLong()
    for (job in jobs.values) if (job["source"] == YOUTUBE && charged(job)) job["deadline"] = job.number("deadline") + paused
    policy[YOUTUBE_PAUSE] = pause - "budgetAt"
    persist()
  }

  /** Songs on their way that may move: paused ones ([ownerHeld]) and those waiting for Wi-Fi ([wifiHeld]) don't keep the service. */
  fun hasWork(): Boolean = published.any { pending(it) && !ownerHeld(it) && !wifiHeld(it) }

  /**
   * Settings › Downloads' and the notification's Pause (Core's `pauseAllDownloads`, which this
   * mirrors): every song not downloaded yet stops at once and goes back in line in its place,
   * uncharged, as [interrupt] puts it; one already downloaded finishes saving. Nothing starts
   * until [resumeAll], except songs the owner asks for meanwhile ([Request.release]). Written at
   * once, so it survives closing Wave and restarting the phone.
   */
  @Synchronized fun pauseAll(transport: DurableTransfer) {
    val before = view.revision
    ownerPauseView = true; releasedView = emptySet()
    savePause()
    for (job in jobs.values) if (job["phase"] in CHARGED && job["importFailure"] == null) requeue(job, transport)
    persistNow(); announce(before)
  }

  /**
   * A playlist's, album's or other group's Pause (Core's `pauseDownloadGroup`): the group's songs
   * not downloaded yet stop at once and go back in line, as [pauseAll] does for every song, and the
   * other groups go on. [key] is Core's `downloadGroupKey` ("playlist:12", "songs"). Its songs
   * asked for meanwhile are held again. Written at once, so it survives a restart.
   */
  @Synchronized fun pauseGroup(key: String, transport: DurableTransfer) {
    val before = view.revision
    pausedGroupsView = pausedGroupsView + key
    releasedView = releasedView.filterTo(mutableSetOf()) { id -> jobs[id]?.let { groupKey(it["origin"] as? Map<*, *>) } != key }
    savePause()
    for (job in jobs.values)
      if (job["phase"] in CHARGED && job["importFailure"] == null && groupKey(job["origin"] as? Map<*, *>) == key) requeue(job, transport)
    persistNow(); announce(before)
  }

  /** The group's Resume (Core's `resumeDownloadGroup`): its songs go on, the ones stopped mid-download from the start. */
  @Synchronized fun resumeGroup(key: String) {
    if (key !in pausedGroupsView) return
    val before = view.revision
    pausedGroupsView = pausedGroupsView - key
    savePause()
    persistNow(); announce(before)
  }

  /** The groups paused on their own ([pauseGroup]). Read without the journal's lock. */
  fun pausedGroups(): Set<String> = pausedGroupsView

  /** Resume (Core's `resumeAllDownloads`): everything paused goes on, the songs stopped mid-download from the start. */
  @Synchronized fun resumeAll() {
    if (policy.remove(OWNER_PAUSE) == null && !anyPause()) return
    val before = view.revision
    ownerPauseView = false; pausedGroupsView = emptySet(); releasedView = emptySet()
    persistNow(); announce(before)
  }

  /** Whether the owner paused downloads ([pauseAll]). Read without the journal's lock. */
  fun ownerPaused(): Boolean = ownerPauseView

  /**
   * Cancel All (Core's `downloadsToCancelAll`): cancels every song waiting or downloading, for
   * every requester, among [ids] (Settings › Downloads' list, which it asked about) or all of them
   * (null: the notification's, which doesn't ask). Downloaded songs finish saving and failed ones
   * stay failed. One write for them all. What it took, for [restore]; null when it took nothing.
   */
  @Synchronized fun cancelAll(ids: List<String>?, transport: DurableTransfer): Removal? {
    val named = ids?.toSet()
    val ending = jobs.values.filter { notDownloaded(it) && (named == null || it["id"] in named) }
    return if (ending.isEmpty()) null else takeOffTheirWay(ending, emptyList(), transport)
  }

  /**
   * Cancel on a song, or on a playlist, album or other list: the requests [videoIds] let go of
   * their downloads that aren't saving yet. One that nobody else asked for ends; a shared one goes
   * on for the others. Failed songs stay failed. What it took, for [restore], counting only the
   * downloads that ended; null for nothing.
   */
  @Synchronized fun cancelRequests(videoIds: List<String>, transport: DurableTransfer): Removal? {
    val named = videoIds.toSet()
    fun asked(song: Map<String, Any?>) = song["videoId"] in named
    val (ending, shared) = jobs.values
      .filter { pending(it) && cancellable(it) && requests(it).any(::asked) }
      .partition { requests(it).all(::asked) }
    if (ending.isEmpty() && shared.isEmpty()) return null
    val released = shared.map { job ->
      val (left, kept) = requests(job).withIndex().partition { asked(it.value) }
      setRequests(job, kept.map { it.value })
      Released(job["id"] as String, left)
    }
    return takeOffTheirWay(ending, released, transport)
  }

  /** Cancels the jobs [ending], in one write with the requests already [released]. */
  private fun takeOffTheirWay(ending: List<MutableMap<String, Any?>>, released: List<Released>, transport: DurableTransfer): Removal {
    val removal = remove(ending, released)
    ending.firstOrNull(::replacement)?.let(::replacementEnded)
    persistNow()
    for (job in ending) { transport.cancel(job["id"] as String); cleanup(job) }
    return removal
  }

  /** Everyone who asked for [job], the song it downloads first. */
  private fun requests(job: Map<String, Any?>): List<Map<String, Any?>> = listOf(job.map("song")) + job.maps("aliases")
  private fun setRequests(job: MutableMap<String, Any?>, songs: List<Map<String, Any?>>) {
    job["song"] = songs.first(); job["aliases"] = songs.drop(1)
  }

  /**
   * Settings › Downloads' Clear All, a reason's Remove or a row's: the failures among [ids] leave
   * for every requester; a song retried since stays. What it took, for [restore]; null for nothing.
   */
  @Synchronized fun clearFailed(ids: List<String>): Removal? {
    val named = ids.toSet()
    val clearing = jobs.values.filter { it["id"] in named && (it["phase"] == "failed" || it["importFailure"] != null) }
    if (clearing.isEmpty()) return null
    val removal = remove(clearing)
    persistNow()
    clearing.forEach(::cleanup)
    return removal
  }

  /** What [cancelAll], [cancelRequests] or [clearFailed] took: how many songs left, and what names them to [restore]. */
  data class Removal(val token: String, val count: Int) {
    fun toMap(): Map<String, Any?> = mapOf("token" to token, "count" to count)
  }
  /** A job as it was taken, and the generation it left with: any other means it was asked for again since. */
  private class Removed(val id: String, val phase: String, val generation: Long)
  /** The requests that left the job [id], which goes on for others, each with its place among them. */
  private class Released(val id: String, val requests: List<IndexedValue<Map<String, Any?>>>)
  private class Taken(val removed: List<Removed>, val released: List<Released>)
  /**
   * The last few removals. In memory only: a cancelled job is forgotten as the journal opens, so
   * a removal can't be undone past that either.
   */
  private val removals = LinkedHashMap<String, Taken>()

  private fun remove(taking: List<MutableMap<String, Any?>>, released: List<Released> = emptyList()): Removal {
    if (taking.isNotEmpty()) lastEnd = "cancelled"
    val token = UUID.randomUUID().toString()
    val removed = taking.map { job ->
      val phase = job["phase"] as String
      job["phase"] = "cancelled"; job["generation"] = job.number("generation") + 1; job.remove("token")
      Removed(job["id"] as String, phase, job.number("generation"))
    }
    removals[token] = Taken(removed, released)
    while (removals.size > REMOVALS_KEPT) removals.remove(removals.keys.first())
    return Removal(token, taking.size)
  }

  /**
   * Undo of the removal [token]: each failure is back with its reason, and each cancelled song
   * waits again in its place, for everyone who asked for it, its download from the start. A request
   * that left a shared download is back on it, unless that was cancelled since. The owner's pause
   * holds them as before. One asked for again since is left alone, and so are the jobs
   * [leave], whose recording Core found asked for under another id. How many came back; null when
   * the journal doesn't know the removal (it opened again since).
   */
  @Synchronized fun restore(token: String, leave: List<String> = emptyList()): Int? {
    val taken = removals.remove(token) ?: return null
    val left = leave.toSet()
    var count = 0
    for (was in taken.removed) {
      val job = jobs[was.id]?.takeIf { it["phase"] == "cancelled" && it.number("generation") == was.generation && was.id !in left } ?: continue
      if (was.phase == "failed" || job["importFailure"] != null) { job["phase"] = was.phase; job["generation"] = was.generation + 1 }
      // Its file reached the Library folder: only its import is left, as when it's asked for again.
      else if (fileStands(job)) { transition(job, "awaitingPublication"); job["generation"] = was.generation + 1 }
      else { for (key in PUBLICATION_KEYS + "replaces") job.remove(key); requeue(job, null) }
      count++
    }
    val asked = jobs.values.flatMapTo(HashSet()) { job -> requests(job).map { it["videoId"] } }
    for (was in taken.released) {
      val job = jobs[was.id]?.takeIf { it["phase"] != "cancelled" && was.id !in left } ?: continue
      val back = was.requests.filter { it.value["videoId"] !in asked }
      if (back.isEmpty()) continue
      setRequests(job, back.fold(requests(job)) { songs, (index, song) -> songs.toMutableList().apply { add(minOf(index, size), song) } })
      count++
    }
    if (count > 0) persistNow()
    return count
  }

  /** Not downloaded yet: what the owner's pause holds and Cancel All cancels (Core's `downloadHeld`). */
  private fun notDownloaded(job: Map<String, Any?>) = job["phase"] in NOT_DOWNLOADED && job["importFailure"] == null

  /** Held by the owner's pause (Core's `downloadHeld`): not downloaded yet, and not asked for again since. */
  private fun ownerHeld(job: Map<String, Any?>) =
    anyPause() && notDownloaded(job) && job["id"] !in releasedView &&
      (ownerPauseView || groupKey(job["origin"] as? Map<*, *>) in pausedGroupsView)

  private fun anyPause() = ownerPauseView || pausedGroupsView.isNotEmpty()

  /** Core's `downloadGroupKey`: "kind:id" for a job's origin, "songs" for none. */
  private fun groupKey(origin: Map<*, *>?): String = if (origin == null) "songs" else "${origin["kind"]}:${origin["id"]}"

  /**
   * Writes the owner's pause into the policy: `all` for [pauseAll], `groups` for [pauseGroup] and
   * the released jobs. With neither left it drops, and the released jobs with it (Core's
   * `resumeDownloadGroup`).
   */
  private fun savePause() {
    if (!anyPause()) { releasedView = emptySet(); policy.remove(OWNER_PAUSE); return }
    policy[OWNER_PAUSE] = mapOf("all" to ownerPauseView, "released" to releasedView.toList(), "groups" to pausedGroupsView.toList())
  }

  /** A pause that changed no job still moves the revision, so readers following [changesSince] hear of it. */
  private fun announce(before: Long) {
    val current = view
    if (current.revision == before) view = JournalView(current.entries, current.revision + 1, current.orderRevision)
  }

  /**
   * The owner's pause as the journal kept it: its released jobs only while they're on their way,
   * and the songs it holds back in line (a restart left them waiting at the front, [ACQUIRING]).
   */
  private fun loadOwnerPause() {
    val pause = policy[OWNER_PAUSE] as? Map<*, *> ?: return
    // A pause saved before groups could pause (#1474) has no `all`: it paused everything.
    ownerPauseView = pause["all"] as? Boolean ?: true
    pausedGroupsView = (pause["groups"] as? List<*>).orEmpty().filterIsInstance<String>().toSet()
    releasedView = (pause["released"] as? List<*>).orEmpty().filterIsInstance<String>().filter { id -> jobs[id]?.let(::pending) == true }.toSet()
    savePause()
    for (job in jobs.values) if (job["phase"] in CHARGED && ownerHeld(job)) requeue(job, null)
  }

  /**
   * The network became metered or unmetered (Android's `NET_CAPABILITY_NOT_METERED`). Going
   * metered with Download only on Wi-Fi on, the songs not downloaded yet stop at once and go back
   * in line in their places, uncharged, as [pauseAll] puts them (a cut transfer starts over); going
   * unmetered, they go on. Written at once, so the wait survives a restart.
   */
  @Synchronized fun setNetwork(metered: Boolean, transport: DurableTransfer) {
    if (metered == meteredView) return
    meteredView = metered
    wifiChanged(transport)
  }

  /** Download only on Wi-Fi turned on or off (the synced preference): off, the waiting songs start on any network. */
  @Synchronized fun setWifiOnly(on: Boolean, transport: DurableTransfer) {
    if (on == wifiOnlyView) return
    wifiOnlyView = on
    wifiChanged(transport)
  }

  /** Whether Download only on Wi-Fi is on. Read without the journal's lock. */
  fun wifiOnly(): Boolean = wifiOnlyView

  /** Whether the network is metered, as last told ([setNetwork]). Read without the journal's lock. */
  fun metered(): Boolean = meteredView

  /** The songs waiting for Wi-Fi ([wifiHeld]): what Settings › Downloads' line counts. */
  fun wifiWaitingCount(): Int = published.count { pending(it) && wifiHeld(it) }

  /**
   * Waits for Wi-Fi (Core's `downloadWaitsForWifi`): not downloaded yet, with the switch on on a
   * metered network, whatever its source. Playing the song only streams it: its download keeps
   * waiting. Reads [job] alone and the views, so it holds on the published copy.
   */
  private fun wifiHeld(job: Map<String, Any?>) =
    wifiOnlyView && meteredView && notDownloaded(job)

  /** The switch or the network changed: songs now held go back in line, and readers see the change. */
  private fun wifiChanged(transport: DurableTransfer?) {
    val before = view.revision
    policy[WIFI] = mapOf("only" to wifiOnlyView, "metered" to meteredView)
    for (job in jobs.values) if (job["phase"] in CHARGED && job["importFailure"] == null && wifiHeld(job)) requeue(job, transport)
    persistNow(); announce(before)
  }

  /** The switch and the network as the journal kept them; songs a restart left at the front wait again. */
  private fun loadWifi() {
    val wifi = policy[WIFI] as? Map<*, *> ?: return
    wifiOnlyView = wifi["only"] as? Boolean ?: true
    meteredView = wifi["metered"] as? Boolean ?: false
    for (job in jobs.values) if (job["phase"] in CHARGED && wifiHeld(job)) requeue(job, null)
  }

  /** Why the download service stops once there's no work ([hasWork]): the last song cancelled, or none left. */
  fun idleStop(): DownloadServiceStop = when {
    heldCount() > 0 -> DownloadServiceStop.PAUSED
    wifiWaitingCount() > 0 -> DownloadServiceStop.WAITING_FOR_WIFI
    lastEnd == "cancelled" -> DownloadServiceStop.CANCELLED
    else -> DownloadServiceStop.QUEUE_EMPTY
  }

  /** The songs the owner's pause holds back ([ownerHeld]): what the paused notification offers to resume. */
  fun heldCount(): Int = published.count(::ownerHeld)

  /** The songs started and not yet in the Library, and those still waiting to start; the notification shows both. */
  fun counts(): DownloadCounts = DownloadCounts.of(published)

  /** The first song started, else the next one waiting; what the notification shows. */
  fun current(): Map<String, Any?>? =
    published.firstOrNull { it["phase"] != "queued" && pending(it) } ?: published.firstOrNull { it["phase"] == "queued" }

  private fun pending(job: Map<String, Any?>) = DownloadCounts.pending(job)

  /** Between its publish decision and its import: what only one song does at a time. */
  private fun saving(job: Map<String, Any?>) = pending(job) &&
    (job["phase"] == "publishing" || job["phase"] == "completed" || (job["phase"] == "awaitingPublication" && job["token"] != null))
  /** Started and not yet accepted and tagged: the part of a download that takes a slot. */
  private fun started(job: Map<String, Any?>) = job["phase"] in ACQUIRING || job["phase"] == "tagging"
  /** A started song that only waits for now, so it leaves its slot to the next one. */
  private fun waits(job: Map<String, Any?>) = job.number("retryAt") > clock() || youtubeHeld(job) ||
    (job["phase"] in DECISIONS && clock() - job.number("phaseAt") >= DECISION_WAIT_MS)

  /** Start queued songs in order while a slot is free. */
  private fun admit() {
    var busy = jobs.values.count { started(it) && !waits(it) }
    var startedCount = jobs.values.count { started(it) && !youtubeHeld(it) }
    val youtubePaused = youtubePaused()
    var changed = false
    for (job in jobs.values) {
      if (busy >= slots || startedCount >= slots * 2) break
      if (job["phase"] != "queued" || (youtubePaused && job["source"] == YOUTUBE) || ownerHeld(job) || wifiHeld(job)) continue
      startBudget(job); transition(job, "preparing")
      busy++; startedCount++; changed = true
    }
    if (changed) persist()
  }

  fun startWork() { stopped = false; budget.resume() }
  /**
   * Stops socket work immediately, without waiting for an IO operation's journal lock. No budget
   * is charged until the work starts again.
   */
  fun stopWork(transport: DurableTransfer) { stopped = true; budget.pause(); for (id in transfers) transport.cancel(id) }

  /**
   * Whether [id]'s transfer still has its turn: it is the job's current step and within its start,
   * queue and stall deadlines. The transport polls this, so a transfer never outlives those rules,
   * even when a cancel arrives before the transfer is registered. Reads the published copy.
   */
  fun transferWanted(id: String): Boolean {
    if (stopped) return false
    val job = published.firstOrNull { it["id"] == id } ?: return false
    return job["phase"] == "transferring" && job.number("attemptDeadline") > budgetNow()
  }

  /**
   * Lets go of [videoId]'s request with no Undo ([cancelRequests] has one): only that requester leaves a shared job. The download
   * itself is cancelled once nobody else asked for it.
   */
  @Synchronized fun cancel(videoId: String, transport: DurableTransfer) {
    val job = jobs.values.firstOrNull { it.map("song")["videoId"] == videoId || it.maps("aliases").any { alias -> alias["videoId"] == videoId } } ?: return
    if (!cancellable(job)) return
    if (job.maps("aliases").isEmpty()) { end(job, transport); return }
    setRequests(job, requests(job).filter { it["videoId"] != videoId })
    persist()
  }

  /** The notification's Cancel: stops job [id] for every requester. */
  @Synchronized fun cancelJob(id: String, transport: DurableTransfer) {
    val job = jobs[id] ?: return
    if (cancellable(job)) end(job, transport)
  }

  /**
   * Settings › Downloads' drag (Core's `moveQueuedJobs`, which this mirrors): the waiting jobs
   * [order] names take the places those same jobs held, in [order]'s order, so they start in
   * that order. Every other job keeps its place, and so does one that started meanwhile. The
   * new order is written at once, so it survives a restart; readers following [changesSince]
   * get it as the jobs' order.
   */
  @Synchronized fun moveQueued(order: List<String>) {
    val named = order.toSet()
    fun moves(job: Map<String, Any?>) = job["phase"] == "queued" && job["id"] in named
    val moving = order.distinct().mapNotNull { id -> jobs[id]?.takeIf(::moves) }
    if (moving.isEmpty()) return
    val next = moving.iterator()
    val reordered = jobs.values.map { job -> if (moves(job)) next.next() else job }
    if (reordered.map { it["id"] } == jobs.keys.toList()) return
    jobs.clear()
    for (job in reordered) jobs[job["id"] as String] = job
    persist()
  }

  /**
   * Too late while publishing or importing. A published file the Library couldn't import shows as a
   * failure with Cancel: cancelling forgets the row and leaves the file in the Library folder.
   */
  private fun cancellable(job: Map<String, Any?>) =
    job["phase"] != "publishing" && !(job["phase"] == "completed" && job["importFailure"] == null)

  private fun end(job: MutableMap<String, Any?>, transport: DurableTransfer) {
    lastEnd = "cancelled"
    // A failure the owner clears was the run's already.
    val ending = pending(job)
    job["phase"] = "cancelled"; job["generation"] = job.number("generation") + 1; job.remove("token")
    if (ending) replacementEnded(job)
    persist(); transport.cancel(job["id"] as String); cleanup(job)
  }

  /**
   * Android stopped the download service (its time limit) or refused to start it: that isn't the
   * songs' fault, and nothing runs until the next start. Songs not downloaded yet go back in line
   * in their places, uncharged, so the run keeps its order and goes on from there; a decision
   * leased before no longer counts. A song already downloaded keeps its step (tagging, saving,
   * its import) for the next start. Stops the work first, as [stopWork] does.
   */
  @Synchronized fun interrupt(transport: DurableTransfer) {
    stopWork(transport)
    var changed = false
    for (job in jobs.values) {
      if (job["phase"] !in CHARGED || job["importFailure"] != null) continue
      requeue(job, transport)
      changed = true
    }
    // Written at once: the service is going, and the process may go with it.
    if (changed) persistNow()
  }

  /** A song not downloaded yet goes back in line in its place, uncharged, its transfer stopped ([interrupt], [pauseAll]). */
  private fun requeue(job: MutableMap<String, Any?>, transport: DurableTransfer?) {
    val id = job["id"] as String
    if (job["phase"] == "transferring") endings[id] = "stopped"
    transport?.cancel(id)
    cleanup(job)
    for (key in listOf("received", "total", "attemptDeadline", "leaseUntil")) job.remove(key)
    job["generation"] = job.number("generation") + 1
    job["attempts"] = 0L
    transition(job, "queued")
  }

  /**
   * What the journal's quality replacements (jobs `upgrade:<id>`, `downgrade:<id>`) did since it
   * was opened, as a run's stop line says it; null when it holds none.
   */
  @Synchronized fun replacementRun(): ReplacementRun? {
    val all = jobs.values.filter { replacement(it) }
    if (all.isEmpty()) return null
    // The latest run only: an earlier run's songs aren't counted again.
    val latest = all.maxOf(::runOf)
    val replacements = all.filter { runOf(it) == latest }
    // What the run's jobs the journal forgot as it opened (imported, cancelled) counted, carried on its others.
    fun carried(key: String) = replacements.maxOf { it.number(key) }.toInt()
    return ReplacementRun(
      replaced = replacements.count { it["acknowledged"] == true } + carried(RUN_REPLACED),
      kept = replacements.count { kept(it) } + carried(RUN_KEPT),
      failed = replacements.count { it["importFailure"] != null || (it["phase"] == "failed" && it["reason"] != NO_BETTER_COPY) },
      waiting = replacements.count(::pending),
      cancelled = replacements.count { cancelledReplacement(it) } + carried(RUN_CANCELLED),
    )
  }

  /** The replacement run [job] belongs to (when its run started; 0 for a job from before runs were kept). */
  private fun runOf(job: Map<String, Any?>): Long = job.number("replacementRun")

  private fun kept(job: Map<String, Any?>) = job["reason"] == NO_BETTER_COPY && job["phase"] in TERMINAL
  private fun cancelledReplacement(job: Map<String, Any?>) = job["phase"] == "cancelled" && job["reason"] != NO_BETTER_COPY

  /**
   * Stamps [job], a quality replacement just asked for, with its run: the one under way (a
   * replacement still on its way), else a new one starting now.
   */
  private fun joinRun(job: MutableMap<String, Any?>) {
    if (!replacement(job)) return
    val underway = jobs.values.firstOrNull { it !== job && replacement(it) && pending(it) }
    job["replacementRun"] = underway?.let(::runOf) ?: clock()
  }

  /**
   * As the journal opens and forgets its imported and cancelled jobs, each run with jobs left
   * carries what the forgotten ones counted on those, so its line still counts them ([replacementRun]).
   */
  private fun carryForgottenReplacements() {
    for ((_, run) in jobs.values.filter { replacement(it) }.groupBy(::runOf)) {
      val forgotten = run.filter { it["phase"] == "cancelled" || it["acknowledged"] == true }
      val left = run - forgotten.toSet()
      if (forgotten.isEmpty() || left.isEmpty()) continue
      val counts = mapOf(
        RUN_REPLACED to forgotten.count { it["acknowledged"] == true },
        RUN_KEPT to forgotten.count { kept(it) },
        RUN_CANCELLED to forgotten.count { cancelledReplacement(it) },
      )
      for ((key, count) in counts) {
        val total = run.maxOf { it.number(key) } + count
        for (job in left) job[key] = total
      }
    }
  }

  /** A quality replacement's counts ([replacementRun]): what its stop line says. */
  data class ReplacementRun(val replaced: Int, val kept: Int, val failed: Int, val waiting: Int, val cancelled: Int)

  private fun replacement(job: Map<String, Any?>) = (job["id"] as String).let { id -> REPLACEMENT_PREFIXES.any { id.startsWith(it) } }

  /** Once [job], a quality replacement, ends: the run's line when it was the last one left. */
  private fun replacementEnded(job: Map<String, Any?>) {
    if (!replacement(job)) return
    val run = replacementRun() ?: return
    if (run.waiting == 0) note(DownloadServiceLines.replacementRun(run, stopped = null))
  }

  /** Called by Android's deadline thread, including the dataSync timeout callback. */
  @Synchronized fun expire(transport: DurableTransfer, stopAll: Boolean = false, stopCause: String? = null) {
    // Checked twice a second: the journal is only written when something was due.
    var changed = false
    var charging = false
    endYoutubePause()
    for (job in jobs.values) {
      if (job["phase"] in TERMINAL || job["acknowledged"] == true || job["importFailure"] != null) continue
      // A queued job's time starts when it gets a slot; a YouTube song held by a pause gets the pause back.
      if (job["phase"] == "queued" || (!stopAll && youtubeHeld(job))) continue
      charging = charging || charged(job)
      // A song being saved (outside the lock: [save]) is left alone until its save is done.
      if (job["phase"] == "publishing" && job["id"] in running) continue
      if (stopAll || outOfTime(job)) {
        changed = true
        if (job["phase"] == "transferring") endings[job["id"] as String] = if (stopAll) "stopped" else "out of time"
        val cause = if (stopAll) stopCause ?: "Android stopped the download service" else "Out of time while ${job["phase"]}"
        if (job["phase"] == "completed") { importFailed(job, "failed", cause); job.remove("token") }
        // Android stopping the work isn't the source's fault; running out of time is.
        else fail(job, if (stopAll) "failed" else "timedOut", cause)
        transport.cancel(job["id"] as String)
      } else if (job["phase"] == "transferring" && job.number("attemptDeadline") <= budgetNow()) {
        changed = true
        transport.cancel(job["id"] as String)
        // Said here: the worker's failure, once the transfer stops, no longer counts.
        val (ending, cause) = silence(job)
        recordCause(job, ending, cause); endings[job["id"] as String] = ending
        retryStream(job)
        job["generation"] = job.number("generation") + 1
      } else if (job["token"] != null && job.number("leaseUntil") < clock()) {
        changed = true
        job.remove("token"); job["generation"] = job.number("generation") + 1
        if (job.number("decisionAttempts") >= MAX_DECISIONS) {
          // JS never answered (it went away, or answering threw): that isn't storage.
          val cause = "No answer to the ${DECISIONS[job["phase"]]} decision after $MAX_DECISIONS leases"
          if (job["phase"] == "completed") importFailed(job, "failed", cause) else fail(job, "failed", cause)
        }
      }
    }
    if (changed) persist()
    if (charging && budgetNow() - budgetWrittenAt >= BUDGET_WRITE_MS) persistNow() else writeIfDue()
  }

  /** Expires what's out of time, then runs the next native step, if there is one, on this thread. */
  fun advance(transport: DurableTransfer, publication: DurablePublication) {
    if (stopped) return
    expire(transport)
    nextStep(transport, publication)?.invoke()
  }

  /**
   * Starts queued songs while a slot is free, then hands out the next native step (a transfer,
   * tagging or publication) of a song no worker is on, for a worker thread to run; null when
   * nothing can go on now. Network IO runs outside the journal lock.
   */
  @Synchronized fun nextStep(transport: DurableTransfer, publication: DurablePublication): (() -> Unit)? {
    if (stopped) return null
    endYoutubePause()
    admit()
    for (job in jobs.values) {
      val id = job["id"] as String
      if (id in running || job.number("retryAt") > clock() || youtubeHeld(job) || ownerHeld(job) || wifiHeld(job)) continue
      if (job["phase"] == "prepared") {
        if (job.number("attempts") >= MAX_ATTEMPTS) { fail(job, exhausted(job), exhaustion(job)); persist(); continue }

        job["attempts"] = job.number("attempts") + 1
        endings.remove(id)
        // YouTube goes on in the part file its last attempt left (YtAudioDownload checks it's the same stream's).
        val kept = (job["sourcePath"] as? String)?.takeIf { job["source"] == YOUTUBE && File(it).isFile }
        job["sourcePath"] = kept ?: DownloadFiles.partFileFor(File(job["targetPath"] as String), "${job["id"]}-${job["generation"]}-${job["attempts"]}").path

        job.remove("received"); job.remove("total")
        job["attemptDeadline"] = withinBudget(job, YOUTUBE_STALL_MS)
        transition(job, "transferring")
        persist()
      }
      if (job["phase"] !in WORK) continue
      val work = job.toMap()
      running += id
      // A step run after the work stopped only lets go of its job; the next start takes it up again.
      return { try { if (!stopped) run(work, transport, publication) } finally { synchronized(this) { running -= id } } }
    }
    return null
  }

  private fun run(work: Map<String, Any?>, transport: DurableTransfer, publication: DurablePublication) {
    val id = work["id"] as String
    val generation = work.number("generation")
    /** The transfer's attempt, for its line when it ends. */
    var attempt: Attempt? = null
    try {
      when (work["phase"]) {
        "transferring" -> {
          val source = File(work["sourcePath"] as String)
          transfers += id
          val transfer = Attempt(work, clock(), source.length()).also { attempt = it }
          val stream = mapOf("source" to YOUTUBE, "videoId" to (work["video"] ?: work.map("song")["videoId"]))
          val audio = transport.receive(id, stream, source, work.map("song").number("durationMs")) { received, total, _ ->
            transfer.progressed(received)
            synchronized(this) {
              val job = held(id, generation, "transferring") ?: return@synchronized
              if (received > job.number("received")) job["attemptDeadline"] = withinBudget(job, YOUTUBE_STALL_MS)
              job["received"] = received; job["total"] = total
              progressed(job)
            }
          }
          synchronized(this) {
            val job = held(id, generation, "transferring") ?: run {
              transfer.ended(endings.remove(id) ?: "cancelled")
              // Ended by the journal as it returned (silence): the next YouTube attempt goes on from its bytes.
              if (!partWaits(jobs[id], source)) source.delete()
              return
            }
            if (stopped) { transfer.ended("stopped"); cleanup(job); transition(job, "prepared"); persist(); return }
            transfer.ended("finished", audio.number("bytes"))
            // A stream YouTube served: JS's throttle reads it as YouTube no longer limiting downloads.
            if (job["source"] == YOUTUBE) job["servedAt"] = clock()
            job["audio"] = clean(audio); job["receiptId"] = UUID.randomUUID().toString(); transition(job, "sourceReady"); persist()
          }
        }
        "tagging" -> {
          // The cover comes over the network: other songs' steps and decisions go on meanwhile.
          val source = File(work["sourcePath"] as String)
          val written = publication.tag(source, work.map("tags"))
          synchronized(this) {
            // Cancelled while it was tagged: the file it tagged goes with it.
            val job = held(id, generation, "tagging") ?: run { source.delete(); return }
            if (stopped) return
            // The digest the tag writer took as it wrote the file: publication needn't read it again.
            if (written != null) job["taggedDigest"] = written else job.remove("taggedDigest")
            transition(job, "awaitingPublication"); persist()
          }
        }
        "publishing" -> save(id, generation, publication)
      }
    } catch (error: Exception) {
      synchronized(this) {
        val job = held(id, generation, work["phase"] as String) ?: run {
          attempt?.ended(endings.remove(id) ?: "cancelled")
          if (work["phase"] == "tagging") File(work["sourcePath"] as String).delete()
          return
        }
        val cause = describe(error)
        if (work["phase"] == "publishing" && job["finalPath"] != null && File(job["finalPath"] as String).isFile && job.number("publicationAttempts") < 3) {
          job["publicationAttempts"] = job.number("publicationAttempts") + 1
          recordCause(job, "publishing again", cause)
        } else if (work["phase"] == "transferring") {
          val reason = (error as? DurableFailure)?.reason ?: "unavailable"
          attempt?.ended(if (stopped) "stopped" else "failed ($reason)")

          if (stopped) { cleanup(job); transition(job, "prepared"); job["attempts"] = maxOf(0L, job.number("attempts") - 1) }
          else if (reason == plan(job).map("refused")["failure"]) refused(job, reason, cause)
          else if (reason in plan(job).strings("retry") && job.number("attempts") < MAX_ATTEMPTS) { recordCause(job, reason, cause); if (!keepsPart(job)) cleanup(job); transition(job, "prepared"); job["retryAt"] = clock() + RETRY_PAUSE_MS * job.number("attempts") }
          else if (reason in plan(job).strings("retry")) fail(job, reason, exhaustion(job, cause))
          else if (reason in plan(job).strings("end")) fail(job, reason, cause)
          else { recordCause(job, reason, cause); retryStream(job) }
        } else {
          // Tagging or publication: storage only when storage is what failed.
          val folder = (job["finalPath"] ?: job["targetPath"])?.let { File(it as String).parentFile }
          val reason = (error as? DurableFailure)?.reason ?: if (DownloadFiles.storageProblem(error, folder)) "storage" else "failed"
          fail(job, reason, cause)
        }
        persist()
      }
    } finally { transfers -= id }
  }

  /**
   * Saves job [id]'s file to the Library: a copy beside its target when the roots changed, then
   * its hash, the move to a free name and the scanner's index. That file work runs outside the
   * journal's lock, so other songs' transfers and decisions go on meanwhile; [expire] leaves the
   * job alone until it's done. Only one song saves at a time ([saving]), and each choice (the
   * copy, the name and hash) is in the journal before the work it leads to, so a crash takes the
   * save up again where it was.
   */
  private fun save(id: String, generation: Long, publication: DurablePublication) {
    val start = synchronized(this) {
      val job = held(id, generation, "publishing") ?: return
      if (stopped) return
      if (job.number("policyRevision") != policy.number("revision") && !id.startsWith("upgrade:")) { transition(job, "awaitingPublication"); persist(); return }
      if (!included(File(job["targetPath"] as String))) { fail(job, "noFolder"); persist(); return }
      job.toMap()
    }
    /** Runs [change] on the job under the lock, unless it moved on meanwhile. */
    fun <T> onJob(change: (MutableMap<String, Any?>) -> T): T? = synchronized(this) { held(id, generation, "publishing")?.let(change) }
    val target = File(start["targetPath"] as String)
    if (id.startsWith("upgrade:") && start["source"] != YOUTUBE) {
      // Recovery is index-only. Never issue a rename even if the target changes after startup.
      if (target.path != start["finalPath"] || !target.isFile || digest(target) != start["digest"]) {
        onJob { transition(it, "cancelled"); persist() }
        return
      }
      val saved = clean(publication.index(target))
      onJob { job -> job["saved"] = saved; transition(job, "completed"); persist() }
      return
    }
    if (start["finalPath"] == null) {
      var source = File(start["sourcePath"] as String)
      // Taken as the file was written (#455): by the tag writer, or by the copy below.
      var written = start["taggedDigest"] as? String
      target.parentFile.mkdirs()
      if (!target.parentFile.isDirectory) throw DurableFailure("storage", java.io.IOException("Couldn't make the folder ${target.parentFile.path}"))
      // A changed root requires a new hidden file on the destination filesystem.
      if (source.parentFile.canonicalFile != target.parentFile.canonicalFile) {
        val local = DownloadFiles.partFileFor(target, "$id-$generation-publication")
        onJob { job -> job["outputPath"] = local.path; persistNow() } ?: return
        written = copyWithDigest(source, local)
        source = local
      }
      // A replacement overwrites the file it replaces; anything else gets a free name beside it.
      val chosen = if (start["replaces"] == target.path) target.path else DownloadFiles.freeName(target).path
      // Only a file whose tag writer didn't write every byte (jaudiotagger's MP3s) is read for it.
      val sum = written ?: digest(source)
      onJob { job -> job["finalPath"] = chosen; job["digest"] = sum; job["publishSource"] = source.path; persistNow() } ?: return
    }
    val chosen = onJob { job ->
      val final = File(job["finalPath"] as String)
      if (!included(final)) { fail(job, "noFolder"); persist(); null } else Triple(final, File(job["publishSource"] as String), job["digest"] as String)
    } ?: return
    var (final, publishSource, sum) = chosen
    val replacing = start["replaces"] == final.path
    // Another file took the chosen name before this one was moved there: the next free one.
    if (!replacing && final.exists() && publishSource.isFile && digest(final) != sum) {
      final = DownloadFiles.freeName(target)
      onJob { job -> job["finalPath"] = final.path; persistNow() } ?: return
    }
    // The replaced file goes in the same step the new one arrives, never before, and only for the
    // very copy whose digest was taken: the rename over it keeps that copy's bytes.
    val moving = replacing && publishSource.isFile
    if (moving) {
      if (digest(publishSource) != sum) {
        onJob { job ->
          for (key in PUBLICATION_KEYS) job.remove(key)
          fail(job, "failed", "The copy to publish changed after its digest was taken; ${final.path} was left as it was"); persist()
        }
        return
      }
      SongFiles.changing { Files.move(publishSource.toPath(), final.toPath(), StandardCopyOption.REPLACE_EXISTING) }
    }
    // A rename keeps the bytes whose digest was taken: only a file found there already (a save
    // taken up again after a crash, or another file) is read to tell whose it is.
    val movedHere = moving || (!final.exists()).also { free -> if (free) Files.move(publishSource.toPath(), final.toPath()) }
    if (!movedHere && digest(final) != sum) {
      onJob { job ->
        // Wave's own copy is gone and another file holds its name: Retry downloads the song again.
        for (key in PUBLICATION_KEYS) job.remove(key)
        fail(job, "failed", "Another file took ${final.path} before it was imported"); persist()
      }
      return
    }
    // Keep the chosen path and proof until scanner/outbox persistence succeeds.
    val saved = clean(publication.index(final))
    onJob { job -> job["saved"] = saved; transition(job, "completed"); cleanup(job); persist() }
  }

  /**
   * One transfer of job [work], started at [startedAt] ([clock]) with [fromByte] already in its
   * part file (a YouTube attempt going on from the one before): what the log says when it ends,
   * the bytes this attempt added to the file, its time and its speed.
   */
  private inner class Attempt(private val work: Map<String, Any?>, private val startedAt: Long, @Volatile private var fromByte: Long) {
    /** How far into the file the transfer last said it was. */
    @Volatile private var received = fromByte
    /** The transfer is [at] bytes into its file; back to an earlier byte when it started over. */
    fun progressed(at: Long) { if (at < fromByte) fromByte = at; received = at }
    /** The attempt ended, the reason given ([how]), with its part file [bytes] long. */
    fun ended(how: String, bytes: Long = received) {
      val received = LogUnits.transfer(maxOf(0L, bytes - fromByte), clock() - startedAt)
      if (work["source"] == YOUTUBE) note("Download ${work["id"]} (youtube) attempt ${work.number("attempts")} $how: $received")

    }
  }


  private fun silence(job: Map<String, Any?>): Pair<String, String> {
    val attempt = "Attempt ${job.number("attempts")}"
    val received = job.number("received")
    val quiet = LogUnits.duration(YOUTUBE_STALL_MS)
    return "cancelled for silence" to if (received > 0) "$attempt went quiet for $quiet after ${LogUnits.size(received)}" else "$attempt got no audio for $quiet"
  }

  private fun held(id: String, generation: Long, phase: String): MutableMap<String, Any?>? = jobs[id]?.takeIf { it.number("generation") == generation && it["phase"] == phase }
  private fun transition(job: MutableMap<String, Any?>, phase: String) { job["phase"] = phase; job["phaseAt"] = clock(); job.remove("token"); job["decisionAttempts"] = 0L; job.remove("retryAt"); job.remove("resumed") }
  /**
   * A YouTube transfer that broke off or stalled leaves its part file to the next attempt, which goes
   * on from its last byte. [fail] and [end] still delete it.
   */
  private fun keepsPart(job: Map<String, Any?>) = job["source"] == YOUTUBE && job["phase"] == "transferring"
  /** Whether [part] is [job]'s YouTube part file, kept for its next attempt ([keepsPart]): the job goes on. */
  private fun partWaits(job: Map<String, Any?>?, part: File) =
    job != null && job["source"] == YOUTUBE && job["phase"] !in TERMINAL && job["sourcePath"] == part.path
  private fun retryStream(job: MutableMap<String, Any?>) {
    if (!keepsPart(job)) cleanup(job)
    if (job.number("attempts") >= MAX_ATTEMPTS) { fail(job, exhausted(job), exhaustion(job)); return }
    transition(job, "prepared")
    // YouTube's stream again: a pause, longer each time, comes first.
    if (job["source"] == YOUTUBE) job["retryAt"] = clock() + RETRY_PAUSE_MS * job.number("attempts")
  }
  /**
   * YouTube refused [job]'s song without a clear reason (Core's `refused` plan): the transfer is
   * tried again after the plan's next pause, from the part file it has, until the pauses run out
   * and the song is unavailable. Refusals count apart from the job's attempts. One while YouTube
   * is paused ([pauseYoutube]) doesn't count: the song waits for the pause to end. `refusedAt` is
   * what JS's throttle reads.
   */
  private fun refused(job: MutableMap<String, Any?>, reason: String, cause: String) {
    val refusal = plan(job).map("refused")
    job["refusedAt"] = clock()
    job["attempts"] = maxOf(0L, job.number("attempts") - 1)
    recordCause(job, reason, cause)
    val pause = youtubePausedNow()
    val pauses = (refusal["pausesMs"] as? List<*>).orEmpty().map { (it as Number).toLong() }
    val count = job.number("refusals")
    if (pause == null && count >= pauses.size) {
      fail(job, refusal["exhausted"] as? String ?: "ytUnavailable", "YouTube refused the song ${count + 1} times; last: $cause")
      return
    }
    transition(job, "prepared")
    if (pause != null) job["retryAt"] = pause.until
    else { job["refusals"] = count + 1; job["retryAt"] = clock() + pauses[count.toInt()] }
  }
  /** The failure plan the prepare answer brought; without one, every failure ends the job. */
  private fun plan(job: Map<String, Any?>) = job.map("failurePlan")
  /**
   * The cause of [job] failing with its attempts used up, with what went wrong last ([lastError],
   * else the cause it keeps). Null when it's the final attempt: the last one's error stays the cause.
   */
  private fun exhaustion(job: Map<String, Any?>, lastError: String? = job["cause"] as? String): String? {
    val attempts = job.number("attempts")
    return if (attempts >= MAX_ATTEMPTS) "Out of attempts ($attempts of $MAX_ATTEMPTS); last error: ${lastError ?: "none"}" else null
  }
  /** What the job fails with once nothing is left to try. */
  private fun exhausted(job: Map<String, Any?>) = plan(job)["exhausted"] as? String ?: "failed"
  private fun setSource(job: MutableMap<String, Any?>) {
    job["source"] = YOUTUBE; job["policy"] = YOUTUBE_M4A
  }
  private fun keepPlans(job: MutableMap<String, Any?>, payload: Map<String, Any?>) {
    (payload["video"] as? String)?.let { job["video"] = it } ?: job.remove("video")
    if (payload["failurePlan"] != null) job["failurePlan"] = clean(payload.map("failurePlan")) else job.remove("failurePlan")

    if (payload["tags"] != null) job["tags"] = clean(payload.map("tags"))
  }


  private fun fail(job: MutableMap<String, Any?>, reason: String, cause: String? = null) {
    if (cause != null) recordCause(job, reason, cause)
    job["reason"] = reason
    job["endedAt"] = clock(); transition(job, "failed"); job["generation"] = job.number("generation") + 1
    if (job["resumeVideo"] == null) cleanup(job)
    lastEnd = "failed"
    replacementEnded(job)
  }
  /** A published file the Library couldn't import, with what went wrong. */
  private fun importFailed(job: MutableMap<String, Any?>, reason: String, cause: String?) {
    job["importFailure"] = reason
    if (cause != null) recordCause(job, reason, cause)
    replacementEnded(job)
  }
  /** Keeps [cause] as what last went wrong with [job], in the journal and the log. */
  private fun recordCause(job: MutableMap<String, Any?>, reason: String, cause: String) {
    job["cause"] = cause.take(MAX_CAUSE)
    log("Download ${job["id"]} (${job["source"] ?: "legacy"}) ${job["phase"]}: $reason; ${job["cause"]}")
  }
  private fun cleanup(job: Map<String, Any?>) { for (key in listOf("sourcePath", "outputPath")) (job[key] as? String)?.let { if (it != job["finalPath"]) File(it).delete() } }
  private fun included(file: File): Boolean {
    val path = file.canonicalFile.toPath()
    return policy.strings("roots").any { path.startsWith(File(it).canonicalFile.toPath()) } && !policy.strings("excluded").any { path.startsWith(File(it).canonicalFile.toPath()) }
  }

  /**
   * Copies the journal for readers. A job whose copy is unchanged keeps its revision; each one
   * that changed gets a new one, as does a change in the jobs' order.
   */
  @Suppress("UNCHECKED_CAST")
  private fun publish() {
    val before = view
    val previous = before.entries.associateBy { it.job["id"] }
    var revision = before.revision
    val entries = jobs.values.map { job ->
      val copy = readerCopy(job)
      previous[job["id"]]?.takeIf { it.job == copy } ?: PublishedJob(copy, ++revision)
    }
    val reordered = entries.size != before.entries.size || entries.indices.any { entries[it].job["id"] != before.entries[it].job["id"] }
    if (reordered && revision == before.revision) revision++
    view = JournalView(entries, revision, if (reordered) revision else before.orderRevision)
  }

  /** [job] as readers see it: marked `waitingForWifi` while it waits for Wi-Fi ([wifiHeld]). */
  @Suppress("UNCHECKED_CAST")
  private fun readerCopy(job: Map<String, Any?>): Map<String, Any?> {
    val copy = clean(job) as MutableMap<String, Any?>
    if (wifiHeld(job)) copy[WAITING_FOR_WIFI] = true else copy.remove(WAITING_FOR_WIFI)
    return copy
  }

  // The job's budget: [JOB_MS] from leaving the queue until its file is downloaded, charged on
  // [budget]'s clock, which stands still while Wave is closed. Saving to the Library (the confirm
  // decision, tagging, its turn and publication) is outside it: a song downloaded in its last
  // minute is saved however long that takes. A transfer is a deadline on the same clock, within the job's.

  private fun budgetNow(): Long = budget.now()
  /** [job]'s budget starts afresh: leaving the queue, retried, or handed over to YouTube Music. */
  private fun startBudget(job: MutableMap<String, Any?>) { job["deadline"] = budgetNow() + JOB_MS }
  /** Whether [job] is where its time is charged: started, and its file not downloaded yet. */
  private fun charged(job: Map<String, Any?>) = job["phase"] in CHARGED
  /** How much of its budget [job] has left (none, or less, once it's over); no end once it's downloaded. */
  private fun budgetLeft(job: Map<String, Any?>): Long = if (charged(job)) job.number("deadline") - budgetNow() else Long.MAX_VALUE
  private fun outOfTime(job: Map<String, Any?>) = budgetLeft(job) <= 0
  /** A deadline [ms] from now on the budget's clock, never past [job]'s own. */
  private fun withinBudget(job: Map<String, Any?>, ms: Long): Long = minOf(budgetNow() + ms, job.number("deadline"))


  // Persistence (#452). A change a restart must keep (a phase, a decision, a failure, a cancel) is shown to readers at once and written by [persist] with the changes
  // around it, at most every [WRITE_MS]; a write appends only what changed ([JournalStore]). Only
  // new jobs ([enqueue], [enqueueAll]: one write for a whole run) and the publication write at
  // once ([persistNow]), the latter before a file is copied into or moved to the Library folder.
  // So a crash loses no job, and at most the last [WRITE_MS] of changes to one: the
  // job goes on from the step it last wrote, which can only redo a step, and a part file that step
  // had made is swept as the journal opens ([sweepParts]). Transfer progress only marks the journal
  // [progressed]: it's written with the next change, or once [PROGRESS_WRITE_MS] has passed (the
  // deadline thread's [expire] sees to that), so a crash loses a few seconds of progress.

  /** When the journal file was last written ([clock]). */
  private var writtenAt = 0L
  /** Whether progress changed since the journal file was last written. */
  private var progressUnwritten = false

  /** When readers were last shown each job's transfer progress ([clock]). */
  private val progressShownAt = HashMap<String, Long>()

  /**
   * [job]'s transfer progress: readers see it within [PROGRESS_SHOW_MS] (only that job is copied
   * for them), the file within [PROGRESS_WRITE_MS].
   */
  private fun progressed(job: Map<String, Any?>) {
    progressUnwritten = true
    val id = job["id"] as String
    if (clock() - (progressShownAt[id] ?: Long.MIN_VALUE / 2) >= PROGRESS_SHOW_MS) { progressShownAt[id] = clock(); publishJob(job) }
    writeIfDue()
  }

  /** Copies only [job] for readers, with a new revision if it changed. */
  @Suppress("UNCHECKED_CAST")
  private fun publishJob(job: Map<String, Any?>) {
    val before = view
    val index = before.entries.indexOfFirst { it.job["id"] == job["id"] }
    if (index < 0) { publish(); return }
    val copy = readerCopy(job)
    if (before.entries[index].job == copy) return
    val revision = before.revision + 1
    val entries = before.entries.toMutableList().also { it[index] = PublishedJob(copy, revision) }
    view = JournalView(entries, revision, before.orderRevision)
  }

  /** Whether a change ([persist]) is waiting for its write. */
  private var unwritten = false
  /** Whether [later] will see to the waiting change. */
  private var writeScheduled = false

  /**
   * Publishes the journal to readers at once, and writes it with the changes around it: at once
   * when the last write was [WRITE_MS] ago or more, else once that's over ([later], or the
   * deadline thread's [expire]).
   */
  private fun persist() {
    publish()
    unwritten = true
    if (clock() - writtenAt >= WRITE_MS) write() else scheduleWrite()
  }

  /**
   * Publishes and writes the journal now, with every change waiting: only before file work a
   * restart must find in the journal (a file copied into or moved to the Library folder), for new
   * jobs ([enqueue], [enqueueAll]: a crash loses no song asked for), and as the journal opens.
   */
  private fun persistNow() { publish(); write() }

  /** Writes what's due: a waiting change once [WRITE_MS] passed since the last write, progress once [PROGRESS_WRITE_MS] did. */
  private fun writeIfDue() {
    val since = clock() - writtenAt
    if ((unwritten && since >= WRITE_MS) || (progressUnwritten && since >= PROGRESS_WRITE_MS)) persistNow()
    else if (unwritten) scheduleWrite()
  }

  private fun scheduleWrite() {
    val later = later ?: return
    if (writeScheduled) return
    writeScheduled = true
    later(maxOf(0L, writtenAt + WRITE_MS - clock())) {
      synchronized(this) {
        writeScheduled = false
        // A full disk: the next change, or the next write that's due, tries again.
        try { writeIfDue() } catch (_: java.io.IOException) {}
      }
    }
  }

  /** Writes what changed since the last write ([JournalStore]); readers' copies are what it writes. */
  private fun write() {
    @Suppress("UNCHECKED_CAST")
    store.write(view.jobs, clean(policy) as Map<String, Any?>, budgetNow())
    writtenAt = clock(); unwritten = false; progressUnwritten = false; budgetWrittenAt = budgetNow()
  }

  /** Writes whatever changed and isn't written yet: the download service stopping, say. */
  @Synchronized fun flush() { if (unwritten || progressUnwritten) persistNow() }

  /** When [takeWriteStats] was last called ([clock]). */
  private var statsSince = clock()

  /** What writing the journal cost since the last call ([JournalWrites]): the download service's journal line. */
  fun takeWriteStats(): JournalWrites {
    val now = clock()
    val span = synchronized(statsLock) { (now - statsSince).also { statsSince = now } }
    return store.takeStats(span)
  }
  private val statsLock = Any()

  companion object {
    /** How many songs download at once. */
    const val SLOTS = 5
    /** How long a started song may wait for JS's answer before it leaves its slot to the next. */
    const val DECISION_WAIT_MS = 30_000L
    const val LEASE_MS = 45_000L
    /** A job's budget from leaving the queue until its file is downloaded: search and transfers. */
    const val JOB_MS = 20 * 60_000L

    /**
     * How long a YouTube transfer may go quiet, from its start or its last byte, before it's
     * cancelled and tried again (in the same part file). Longer than the range downloader's own
     * retries ([RangeDownload.RETRY_CYCLE_MS]): it retries ranges, the journal gives up on a dead transfer.
     */
    const val YOUTUBE_STALL_MS = 4 * 60_000L
    /**
     * How often, at most, the journal writes the changes that come between (#452): what a crash
     * can lose of them, the publication's own writes aside ([persistNow]).
     */
    const val WRITE_MS = 1_000L
    /** How long transfer progress may go unwritten: what a crash can lose of it. */
    const val PROGRESS_WRITE_MS = 5_000L
    /**
     * How long the budget's clock may go unwritten while jobs are charged: what a crash, or
     * Android killing Wave, can forgive of a job's budget.
     */
    const val BUDGET_WRITE_MS = 30_000L
    /** How often readers (JS's rows, the notification) are shown a transfer's progress. */
    const val PROGRESS_SHOW_MS = 1_000L
    const val MAX_ATTEMPTS = 6L
    /** The pause before a transfer from YouTube's stream again: times the attempts so far. */
    const val RETRY_PAUSE_MS = 2_000L
    const val MAX_DECISIONS = 3L
    /** A cause is a line for the Downloads page and the log, not a stack trace. */
    const val MAX_CAUSE = 1_000
    /** How many removals [restore] still knows: a toast's Undo is for the latest, or one it just replaced. */
    private const val REMOVALS_KEPT = 4
    private const val RECOVERY_PARTS = "recoveryParts"
    private val LEGACY_FIELDS = listOf("recording", "peer", "candidates", "candidateIndex", "queuePosition", "queueDeadline",
      "resumeAttemptDeadline", "resumeQueueDeadline", "soulseekDeadline", "fallback", "fellBackFrom", "fellBackCause")
    /** Where the journal keeps the pause on YouTube downloads ([pauseYoutube]), beside the Library policy. */
    private const val YOUTUBE_PAUSE = "youtubePause"
    /** Where the journal keeps the owner's pause ([pauseAll]) and the jobs released from it; present while paused. */
    private const val OWNER_PAUSE = "ownerPause"
    /** Where the journal keeps Download only on Wi-Fi and whether the network is metered ([setNetwork]). */
    private const val WIFI = "wifi"
    /** What readers see on a job waiting for Wi-Fi ([readerCopy]). */
    private const val WAITING_FOR_WIFI = "waitingForWifi"
    /** An older build's mark that the owner played the song while it waited for Wi-Fi; no longer read. */
    private const val PLAY_NOW = "playNow"
    /** Not downloaded yet ([notDownloaded]). */
    private val NOT_DOWNLOADED = setOf("queued", "preparing", "prepared", "transferring")
    const val YOUTUBE = "youtube"

    private const val YOUTUBE_M4A = "youtube-m4a"
    private val TERMINAL = setOf("failed", "cancelled")
    /** What a publication writes on its job: where it goes, the digests that tell it, the copy it moves. Every reset clears them all. */
    /** What a replacement run's jobs the journal forgot as it opened counted, carried on the run's others. */
    private const val RUN_REPLACED = "runReplaced"
    private const val RUN_KEPT = "runKept"
    private const val RUN_CANCELLED = "runCancelled"
    private val PUBLICATION_KEYS = listOf("finalPath", "digest", "taggedDigest", "publishSource")
    /** Quality replacements' job ids (Core's `qualityJobId`). */
    private val REPLACEMENT_PREFIXES = listOf("upgrade:", "downgrade:")
    /** A replacement's failure for finding no better copy (Core's `NO_BETTER_COPY_FOUND`): the song keeps its file. */
    private const val NO_BETTER_COPY = "notFound"
    /**
     * Until the audio is accepted; afterwards a failure is the save's, which YouTube would share.
     * The phases a song killed with Wave is resumed from, which [DownloadCounts] counts waiting.
     */
    internal val ACQUIRING = setOf("preparing", "prepared", "transferring", "sourceReady")
    /** Where a job's budget is charged: until its file is downloaded. */
    private val CHARGED = setOf("preparing", "prepared", "transferring")
    private val DECISIONS = mapOf("preparing" to "prepare", "sourceReady" to "confirm", "awaitingPublication" to "publish", "completed" to "import")
    /** The phases with native work: a worker thread runs them. */
    private val WORK = setOf("transferring", "tagging", "publishing")
  }
}

class DurableFailure(val reason: String, cause: Throwable? = null) : java.io.IOException(reason, cause)

/** What changed in the journal since a reader's revision ([DurableDownloads.changesSince]). */
data class JournalChanges(val revision: Long, val jobs: List<Map<String, Any?>>, val ids: List<String>?) {
  fun toMap(): Map<String, Any?> = mapOf("revision" to revision, "jobs" to jobs, "ids" to ids)
}

/** A job as readers see it, with the revision it last changed at. */
private class PublishedJob(val job: Map<String, Any?>, val revision: Long)

/** What readers see of the journal: its jobs in order, its revision and when the order last changed. */
private class JournalView(val entries: List<PublishedJob>, val revision: Long, val orderRevision: Long) {
  val jobs: List<Map<String, Any?>> = entries.map { it.job }
}

/**
 * What the download notification counts (Core's `queuedDownloadCounts`, the same rule): songs
 * started, which hold the queue's slots ([running]: never more than twice [DurableDownloads.SLOTS]);
 * songs not started yet ([left]), those started before Wave was killed and not taken up again
 * included; and songs downloaded that wait their turn to be saved to the Library, one at a time
 * ([saving]), which pile up in a big run (#466).
 */
data class DownloadCounts(val running: Int, val left: Int, val saving: Int = 0) {
  /** The counts as the app log says them: "5 downloading, 600 saving, 1000 waiting" (saving only when any are). */
  fun line(): String = "$running downloading, " + (if (saving > 0) "$saving saving, " else "") + "$left waiting"

  companion object {
    /** Whether [job] is still on its way: not failed or cancelled, nor imported (or failed to import). */
    fun pending(job: Map<*, *>): Boolean =
      job["phase"] != "failed" && job["phase"] != "cancelled" &&
        !(job["phase"] == "completed" && (job["acknowledged"] == true || job["importFailure"] != null))

    /** Until the audio is accepted ([DurableDownloads] resumes these after Wave was killed). */
    private val ACQUIRING = DurableDownloads.ACQUIRING
    /** Started and not yet tagged: what holds a slot. */
    private val STARTED = ACQUIRING + "tagging"

    /** [jobs] counted: those holding a slot, those waiting, and those waiting to be saved. The one rule, for the notification and the app log. */
    fun of(jobs: Collection<Map<*, *>>): DownloadCounts {
      var running = 0
      var left = 0
      var saving = 0
      for (job in jobs) {
        if (!pending(job)) continue
        when {
          job["phase"] == "queued" || (job["resumed"] == true && job["phase"] in ACQUIRING) -> left++
          job["phase"] in STARTED -> running++
          else -> saving++
        }
      }
      return DownloadCounts(running = running, left = left, saving = saving)
    }
  }
}

/**
 * What went wrong, as `<exception class>: <message>`, then what caused it (`<-`). A
 * [DurableFailure] only carries the reason it was given, so what it wraps describes it.
 */
fun describe(error: Throwable): String =
  generateSequence(error) { it.cause?.takeIf { cause -> cause !== it } }
    .filterNot { it is DurableFailure && it.cause != null }
    .take(4)
    .joinToString(" <- ") { if (it.message.isNullOrBlank()) it.javaClass.name else "${it.javaClass.name}: ${it.message}" }
    .take(DurableDownloads.MAX_CAUSE)

private fun Map<String, Any?>.number(key: String): Long = (get(key) as? Number)?.toLong() ?: 0L
private fun Boolean?.orFalse(): Boolean = this ?: false
@Suppress("UNCHECKED_CAST")
private fun Map<String, Any?>.map(key: String): Map<String, Any?> = get(key) as? Map<String, Any?> ?: emptyMap()
@Suppress("UNCHECKED_CAST")
private fun Map<String, Any?>.maps(key: String): List<Map<String, Any?>> = get(key) as? List<Map<String, Any?>> ?: emptyList()
@Suppress("UNCHECKED_CAST")
private fun Map<String, Any?>.strings(key: String): List<String> = get(key) as? List<String> ?: emptyList()

private fun digest(file: File): String = file.inputStream().use { input -> FileDigest.of(input) }

/** Copies [from] to [to], synced, and returns the copy's digest, taken as its bytes go by. */
private fun copyWithDigest(from: File, to: File): String = FileInputStream(from).use { input ->
  FileOutputStream(to).use { out -> FileDigest.of(input) { buffer, count -> out.write(buffer, 0, count) }.also { out.fd.sync() } }
}

/** Persist only standard JDK maps (in order)/lists/scalars; no app classes or credentials enter the journal. */
private fun clean(value: Any?): Any? = when (value) {
  is Map<*, *> -> LinkedHashMap<String, Any?>().apply { for ((key, item) in value) put(key as String, clean(item)) }
  is List<*> -> ArrayList(value.map(::clean))
  is String, is Number, is Boolean, null -> value
  else -> throw IllegalArgumentException("Unsupported persisted value")
}
