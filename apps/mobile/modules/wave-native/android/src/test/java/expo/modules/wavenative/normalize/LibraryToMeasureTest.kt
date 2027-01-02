package expo.modules.wavenative.normalize

import java.io.File
import java.io.RandomAccessFile
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class LibraryToMeasureTest {
  @get:Rule
  val folder = TemporaryFolder()

  private fun song(id: Long, sizeBytes: Long = 1_000) = LibrarySong(id, "/Music/$id.flac", sizeBytes, 1)

  @Test fun onlyEnabledWorkRunsAndTheJournalRestoresBothWindows() {
    val all = song(1).copy(tasks = 7)
    val list = open()
    list.replace(listOf(all))
    val edges = list.next(6)!!
    assertEquals(6, edges.tasks)
    list.record(edges, LibraryResult.Kind.EDGES, 0.0, 0.0, "intro", "outro")
    val again = open()
    assertNull(again.next(6))
    assertEquals("intro", again.results(1).single().head)
    assertEquals("outro", again.results(1).single().tail)
    assertEquals(song(1), again.next(1))
    again.forget(1)
    assertEquals(song(1), open().next())
    again.replace(listOf(all.copy(sizeBytes = 999)))
    assertEquals(7, again.next()!!.tasks)
  }

  @Test fun aWindowSavedByThePlayerAfterHandoverIsNotDecodedAgain() {
    val file = song(1).copy(tasks = LibrarySong.EDGES)
    val list = open()
    list.replace(listOf(file))
    list.playerKept(file.copy(tasks = LibrarySong.HEAD))
    list.playerKept(file.copy(tasks = LibrarySong.HEAD))
    assertEquals(1, list.results(10).size)
    assertEquals(LibrarySong.TAIL, open().next()!!.tasks)
    list.forget(1)
    assertEquals(LibrarySong.TAIL, open().next()!!.tasks)
    list.playerKept(file.copy(sizeBytes = 999, tasks = LibrarySong.TAIL))
    assertEquals(LibrarySong.TAIL, list.next()!!.tasks)
  }

  /** A guard for which Wave crashed on the songs at these paths. */
  private fun crashedOn(vararg paths: String): CrashGuard {
    val dir = File(folder.root, "guard")
    for ((n, path) in paths.withIndex()) {
      CrashGuard(dir, 1, n, { 0 }) { _, _ -> 5 }.around(path) { File(dir, CrashGuard.MARK_FILE).copyTo(File(dir, "left")) }
      File(dir, "left").renameTo(File(dir, CrashGuard.MARK_FILE))
      CrashGuard(dir, 1, 100 + n, { 0 }) { _, _ -> 5 }.leftMs()
    }
    return CrashGuard(dir, 1, 1000, { 0 }) { _, _ -> null }
  }

  @Test fun aSongWaveCrashedOnComesLastAndNotAtAllTheSecondTime() {
    fun real(id: Long) = File(folder.root, "$id.flac").apply { writeText("$id") }.let { LibrarySong(id, it.path, it.length(), it.lastModified()) }
    val songs = listOf(real(1), real(2), real(3))
    LibraryToMeasure(folder.root).replace(songs)
    val guard = crashedOn(songs[0].path, songs[1].path, songs[1].path)
    val list = LibraryToMeasure(folder.root, guard)
    assertEquals(2, list.left())
    assertEquals(songs[2], list.next())
    list.record(songs[2], LibraryResult.Kind.MEASURED, -10.0, 0.9)
    assertEquals(songs[0], list.next())
    list.record(songs[0], LibraryResult.Kind.MEASURED, -10.0, 0.9)
    assertNull(list.next())
    assertEquals(0, list.left())
    // Nothing is kept of the one left out, so it's still the Library's to measure.
    assertEquals(listOf(3L, 1L), list.results(10).map { it.song.id })
  }

  private fun open() = LibraryToMeasure(folder.root)

  private fun LibraryToMeasure.measured(id: Long) = record(song(id), LibraryResult.Kind.MEASURED, -10.0, 0.9)

  @Test
  fun theJobWorksThroughTheListInItsOrder() {
    val list = open()
    list.replace(listOf(song(3), song(1), song(2)))
    assertEquals(song(3), list.next())
    list.measured(3)
    assertEquals(song(1), list.next())
    assertEquals(2, list.left())
    list.record(song(1), LibraryResult.Kind.UNMEASURABLE, 0.0, 0.0)
    list.measured(2)
    assertNull(list.next())
    assertEquals(0, list.left())
    assertEquals(listOf(1L, 2L, 3L), list.results(10).map { it.seq })
    assertEquals(LibraryResult(1, song(3), LibraryResult.Kind.MEASURED, -10.0, 0.9), list.results(10).first())
  }

  @Test
  fun theListAndItsResultsOutliveTheProcess() {
    open().apply {
      replace(listOf(song(1), song(2)))
      measured(1)
    }
    val again = open()
    assertEquals(song(2), again.next())
    assertEquals(listOf(song(1)), again.results(10).map { it.song })
  }

  @Test
  fun aResultCutOffMidWriteIsDroppedAndTheOnesBeforeItKept() {
    open().apply {
      replace(listOf(song(1), song(2), song(3)))
      measured(1)
      measured(2)
    }
    val journal = File(folder.root, LibraryToMeasure.RESULTS_FILE)
    RandomAccessFile(journal, "rw").use { it.setLength(it.length() - 3) }
    val again = open()
    assertEquals(listOf(song(1)), again.results(10).map { it.song })
    assertEquals(song(2), again.next())
    // Results kept after the cut read back whole.
    again.measured(2)
    assertEquals(listOf(song(1), song(2)), open().results(10).map { it.song })
  }

  @Test
  fun resultsTheAppTookInLeaveTheListWithTheirSongs() {
    val list = open()
    list.replace(listOf(song(1), song(2), song(3)))
    list.measured(1)
    list.record(song(2), LibraryResult.Kind.UNREADABLE, 0.0, 0.0)
    list.forget(2)
    assertEquals(emptyList<LibraryResult>(), list.results(10))
    assertEquals(song(3), list.next())
    assertEquals(1, list.left())
    assertEquals(song(3), open().next())
    assertEquals(1, open().left())
  }

  @Test
  fun aNewListKeepsTheResultsNotTakenInAndDoesntMeasureTheirSongsAgain() {
    val list = open()
    list.replace(listOf(song(1), song(2)))
    list.measured(1)
    // The app's new list still has song 1 (it hasn't taken its result in), a changed file and a new one.
    list.replace(listOf(song(1), song(2, sizeBytes = 2_000), song(4)))
    assertEquals(song(2, sizeBytes = 2_000), list.next())
    assertEquals(2, list.left())
    assertEquals(listOf(song(1)), list.results(10).map { it.song })
  }

  @Test
  fun anEmptyListLeavesNothingToMeasure() {
    val list = open()
    list.replace(listOf(song(1)))
    list.replace(emptyList())
    assertNull(list.next())
    assertNull(open().next())
  }

  @Test
  fun resultsAreHandedOverAFewAtATime() {
    val list = open()
    list.replace((1L..5L).map { song(it) })
    (1L..5L).forEach { list.measured(it) }
    assertEquals(listOf(1L, 2L), list.results(2).map { it.seq })
    list.forget(2)
    assertEquals(listOf(3L, 4L), list.results(2).map { it.seq })
  }

  @Test
  fun aResultsPlaceKeepsGrowingOnceItsEarlierOnesAreForgotten() {
    open().apply {
      replace(listOf(song(1), song(2)))
      measured(1)
      forget(1)
    }
    val again = open()
    // A place the app forgot through never comes back for a new result.
    assertEquals(2L, again.measured(2).seq)
  }

  @Test
  fun onlyM4aEndsMeasuredTheOldWayAreMeasuredAgainAndAHalfDoneRunGoesOn() {
    val m4a = LibrarySong(1, "/Music/1.M4A", 1_000, 1, LibrarySong.EDGES)
    val mp3 = LibrarySong(2, "/Music/2.mp3", 1_000, 1, LibrarySong.EDGES)
    assertEquals(3, BeatEdge.methodFor(m4a.path))
    assertEquals(2, BeatEdge.methodFor(mp3.path))
    // The build before kept both files' ends, and the app hadn't taken them in.
    val older = LibraryResult(1, m4a, LibraryResult.Kind.EDGES, 0.0, 0.0, "old", "old", method = 2)
    val right = LibraryResult(2, mp3, LibraryResult.Kind.EDGES, 0.0, 0.0, "good", "good", method = 2)
    open().apply {
      replace(listOf(m4a, mp3))
      keep(older)
      keep(right)
    }
    val updated = open()
    assertEquals(listOf(false, true), updated.results(10).map { it.current })
    assertEquals(m4a, updated.next())
    assertEquals(1, updated.left())
    updated.record(m4a, LibraryResult.Kind.EDGES, 0.0, 0.0, "new", "new")
    val resumed = open()
    assertNull(resumed.next())
    assertEquals(3, resumed.results(10).last().method)
    assertEquals(true, resumed.results(10).last().current)
  }

  /** Writes [result] as an earlier build would have. */
  private fun keep(result: LibraryResult) =
    File(folder.root, LibraryToMeasure.RESULTS_FILE).appendBytes(LibraryToMeasure.bytesOf(result))
}
