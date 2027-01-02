package expo.modules.wavenative.normalize

/**
 * One run of the charging job ([LibraryMeasurements]): measures the files of [list] without a
 * result, in its order, one at a time ([measure]: null when the queue's measurements took the
 * meter, and the file is measured again), keeping each result as it's done ([kept] hears of it).
 * It ends when every file is done, when [stopped] says so (unplugged, Normalize Volume off,
 * Android stopping the job), or once its share of time ([budgetMs]) is up, so a run fits
 * Android's limits for a background job and the next one goes on from there. It doesn't begin
 * while it's [held] after a crash ([CrashGuard]).
 */
class ChargingRun(
  private val list: LibraryToMeasure,
  private val measure: (song: LibrarySong, stop: () -> Boolean) -> ChargingReading?,
  private val stopped: () -> Boolean,
  private val now: () -> Long,
  private val budgetMs: Long,
  private val enabled: Int = LibrarySong.LOUDNESS,
  private val kept: (LibraryResult) -> Unit = {},
  private val held: () -> Boolean = { false },
) {
  enum class Ended { DONE, OUT_OF_TIME, STOPPED, HELD }

  /** What a run did: files measured, unmeasurable and not opened, and those [left] after it. */
  data class Summary(val measured: Int, val unmeasurable: Int, val unreadable: Int, val left: Int, val ended: Ended,
    val edges: Int = 0, val skipped: Int = 0, val failed: Int = 0,
  ) {
    /** Whether the job runs again for what's left (a stopped one is rescheduled by Android). */
    val again: Boolean get() = ended == Ended.OUT_OF_TIME
  }

  fun run(): Summary {
    val startedAt = now()
    var measured = 0
    var unmeasurable = 0
    var unreadable = 0
    var edges = 0
    var skipped = 0
    var failed = 0
    fun ended(how: Ended) = Summary(measured, unmeasurable, unreadable, list.left(enabled), how,
      edges, if (enabled and LibrarySong.EDGES == 0) 0 else skipped, failed)
    if (held()) return ended(Ended.HELD)
    while (true) {
      if (stopped()) return ended(Ended.STOPPED)
      val song = list.next(enabled) ?: return ended(Ended.DONE)
      if (now() - startedAt >= budgetMs) return ended(Ended.OUT_OF_TIME)
      val reading = measure(song, stopped) ?: continue
      val outcome = reading.loudness
      if (outcome == FileLoudness.Outcome.Cancelled || stopped()) return ended(Ended.STOPPED)
      when {
        song.tasks and LibrarySong.EDGES == 0 -> skipped++
        (song.tasks and LibrarySong.HEAD != 0 && !measured(reading.head)) ||
          (song.tasks and LibrarySong.TAIL != 0 && !measured(reading.tail)) -> failed++
        else -> edges++
      }
      val kind = when (outcome) {
        is FileLoudness.Outcome.Measured -> LibraryResult.Kind.MEASURED.also { measured++ }
        is FileLoudness.Outcome.Unmeasurable -> LibraryResult.Kind.UNMEASURABLE.also { unmeasurable++ }
        FileLoudness.Outcome.Unreadable -> LibraryResult.Kind.UNREADABLE.also { unreadable++ }
        FileLoudness.Outcome.Cancelled -> return ended(Ended.STOPPED)
        null -> LibraryResult.Kind.EDGES
      }
      val loud = outcome as? FileLoudness.Outcome.Measured
      val result = list.record(song, kind, loud?.loudness ?: 0.0, loud?.peak ?: 0.0, reading.head, reading.tail)
      kept(result)
    }
  }

  private fun measured(edge: String?) = edge != null && edge != BeatEdge.FAILED

  companion object {
    /**
     * The app log's line for a run, which never names a song: "Charging run measured 12 songs,
     * 1 unmeasurable; 340 left (time's up, going on in the next run)". [stopped] says why a
     * stopped run stopped.
     */
    fun line(summary: Summary, stopped: String? = null): String {
      val counts = buildList {
        add("measured ${summary.measured} song${if (summary.measured == 1) "" else "s"}")
        if (summary.unmeasurable > 0) add("${summary.unmeasurable} unmeasurable")
        if (summary.edges + summary.failed + summary.skipped > 0)
          add("beats: ${summary.edges} measured, ${summary.skipped} skipped, ${summary.failed} failed")
        if (summary.unreadable > 0) add("${summary.unreadable} unreadable")
      }
      val why = when (summary.ended) {
        Ended.DONE -> "nothing left to measure"
        Ended.OUT_OF_TIME -> "time's up, going on in the next run"
        Ended.STOPPED -> stopped ?: "stopped"
        Ended.HELD -> "waiting a day after Wave crashed while measuring"
      }
      return "Charging run ${counts.joinToString(", ")}; ${summary.left} left ($why)"
    }
  }
}

/** No loudness outcome means the file had a value or only Smart Crossfade was enabled. */
data class ChargingReading(val loudness: FileLoudness.Outcome?, val head: String? = null, val tail: String? = null)
