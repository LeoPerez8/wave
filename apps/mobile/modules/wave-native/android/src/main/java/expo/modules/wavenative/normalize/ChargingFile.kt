package expo.modules.wavenative.normalize

import java.io.File

/** A whole-file loudness decode feeds the two meters. Files with gain tags or
 * existing loudness only open the missing windows. Never pass a URL to MediaExtractor.
 * A window the file can't give is [BeatEdge.FAILED]; one that couldn't be tried now is null. A
 * failed whole-file decode leaves its edges null: their own windows may still be readable. */
internal object ChargingFile {
  fun measure(
    song: LibrarySong,
    stop: () -> Boolean,
    whole: (String, () -> Boolean, WholeEdges?) -> FileLoudness.Outcome = FileLoudness::measure,
    window: (String, Boolean, () -> Boolean) -> BeatEdge? = FileBeat::measure,
  ): ChargingReading {
    val file = File(song.path)
    fun matches() = file.isAbsolute && file.isFile && file.length() == song.sizeBytes &&
      file.lastModified() == song.modifiedAt
    val cancelled = ChargingReading(FileLoudness.Outcome.Cancelled)
    val missing = ChargingReading(FileLoudness.Outcome.Unreadable)
    if (stop()) return cancelled
    if (!matches()) return missing
    val head = song.tasks and LibrarySong.HEAD != 0
    val tail = song.tasks and LibrarySong.TAIL != 0
    val reading = if (song.tasks and LibrarySong.LOUDNESS != 0) {
      val edges = if (head || tail) WholeEdges(head, tail) else null
      val outcome = whole(song.path, stop, edges)
      if (outcome == FileLoudness.Outcome.Cancelled || stop()) return cancelled
      ChargingReading(outcome, edges?.head()?.json(), edges?.tail()?.json())
    } else {
      fun edge(tail: Boolean) = try {
        window(song.path, tail, stop)?.json() ?: BeatEdge.FAILED
      } catch (e: FilePcm.Stop) {
        throw e
      } catch (e: Exception) {
        if (FileBeat.lasting(e, file)) BeatEdge.FAILED else null
      }
      try {
        val intro = if (head) edge(false) else null
        if (stop()) return cancelled
        val outro = if (tail) edge(true) else null
        if (stop()) return cancelled
        if (intro == null && outro == null) return missing
        ChargingReading(null, intro, outro)
      } catch (_: FilePcm.Stop) {
        // The switch that stopped it may be back on by now: [stop] alone can't be asked.
        return cancelled
      }
    }
    return if (matches()) reading else missing
  }

  private fun BeatEdge.json() =
    """{"trimMs":$trimMs,"beatMs":$beatMs,"periodMs":$periodMs,"confidence":$confidence}"""
}
