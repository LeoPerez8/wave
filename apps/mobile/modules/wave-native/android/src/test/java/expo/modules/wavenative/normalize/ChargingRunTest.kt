package expo.modules.wavenative.normalize

import java.io.FileNotFoundException
import java.io.IOException
import java.nio.ByteBuffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ChargingRunTest {
  @get:Rule
  val folder = TemporaryFolder()

  private fun song(id: Long) = LibrarySong(id, "/Music/$id.flac", 1_000, 1)

  /** A phone on its charger with the Library files [ids] to measure, each taking a minute. */
  private inner class Phone(ids: List<Long>) {
    val list = LibraryToMeasure(folder.root).apply { replace(ids.map(::song)) }
    val measured = mutableListOf<String>()
    val kept = mutableListOf<Long>()
    var clockMs = 0L
    var plugged = true
    var held = false
    var unplugDuring: String? = null
    var queueTakesOver: MutableSet<String> = mutableSetOf()
    var outcomeOf: (String) -> FileLoudness.Outcome = { FileLoudness.Outcome.Measured(-10.0, 0.9) }

    fun run(budgetMs: Long = 60 * 60_000L) = ChargingRun(
      list = list,
      measure = { file, stop ->
        val path = file.path
        measured += path
        clockMs += 60_000
        if (path == unplugDuring) plugged = false
        when {
          stop() -> ChargingReading(FileLoudness.Outcome.Cancelled)
          queueTakesOver.remove(path) -> null
          else -> ChargingReading(outcomeOf(path))
        }
      },
      stopped = { !plugged },
      now = { clockMs },
      budgetMs = budgetMs,
      kept = { kept += it.song.id },
      held = { held },
    ).run()
  }

  @Test fun aHeldRunDecodesNothingAndKeepsTheListForLater() {
    val phone = Phone(listOf(1, 2)).apply { held = true }
    val summary = phone.run()
    assertEquals(ChargingRun.Ended.HELD, summary.ended)
    assertFalse(summary.again)
    assertEquals(listOf<String>(), phone.measured)
    assertEquals("Charging run measured 0 songs; 2 left (waiting a day after Wave crashed while measuring)", ChargingRun.line(summary))
    phone.held = false
    assertEquals(2, phone.run().measured)
  }

  @Test fun aSingleDecodeFeedsBothMetersButKnownGainNeedsOnlyTheMissingWindows() {
    val file = folder.newFile()
    val all = LibrarySong(1, file.absolutePath, file.length(), file.lastModified(), LibrarySong.ALL)
    var decodes = 0
    var stop = false
    val windows = mutableListOf<Boolean>()
    fun read(song: LibrarySong) = ChargingFile.measure(song, { stop },
      whole = { _, _, edges ->
        decodes++
        edges?.add(ByteBuffer.allocate(16000), PcmEncoding.PCM_16BIT, 8000, 1)
        FileLoudness.Outcome.Unmeasurable("silent")
      },
      window = { _, tail, _ ->
        windows += tail
        if (!tail) stop = true
        BeatEdge(120.0, null, null, 0.0)
      },
    )
    val both = read(all)
    assertTrue(both.head != null && both.tail != null)
    assertTrue(windows.isEmpty())
    assertEquals(1, decodes)
    val outro = read(all.copy(tasks = LibrarySong.TAIL))
    assertEquals(null, outro.loudness)
    assertEquals(null, outro.head)
    assertTrue(outro.tail != null)
    assertEquals(listOf(true), windows)
    assertEquals(FileLoudness.Outcome.Cancelled, read(all.copy(tasks = LibrarySong.EDGES)).loudness)
    assertEquals(listOf(true, false), windows)
    stop = false
    assertEquals(FileLoudness.Outcome.Unreadable, read(all.copy(sizeBytes = 1)).loudness)
    assertEquals(FileLoudness.Outcome.Unreadable, read(all.copy(path = "https://example.org")).loudness)
    assertEquals(1, decodes)
  }

  private val edge = BeatEdge(120.0, null, null, 0.0)

  /** What a read of both ends gives when the windows do [head] and [tail]. */
  private fun ends(tasks: Int = LibrarySong.EDGES, stop: () -> Boolean = { false },
    head: () -> BeatEdge? = { edge }, tail: () -> BeatEdge? = { edge },
  ): ChargingReading {
    val file = folder.newFile()
    return ChargingFile.measure(LibrarySong(1, file.absolutePath, file.length(), file.lastModified(), tasks), stop,
      window = { _, atTail, _ -> if (atTail) tail() else head() })
  }

  @Test fun anEndTheFileCantGiveIsKeptAsFailedBesideTheOneItCan() {
    val one = ends(tail = { error("seek") })
    assertEquals(null, one.loudness)
    assertTrue(one.head!!.contains("trimMs"))
    assertEquals(BeatEdge.FAILED, one.tail)
    val both = ends(head = { null }, tail = { throw IOException("malformed") })
    assertEquals(ChargingReading(null, BeatEdge.FAILED, BeatEdge.FAILED), both)
    assertEquals(ChargingReading(null, null, BeatEdge.FAILED), ends(LibrarySong.TAIL, tail = { error("seek") }))
  }

  @Test fun anEndThatCouldntBeTriedNowIsNotKeptAsFailed() {
    val noDecoder = { throw FilePcm.NoDecoder(IOException("busy")) }
    assertEquals(FileLoudness.Outcome.Unreadable, ends(head = noDecoder, tail = { throw FileNotFoundException() }).loudness)
    val one = ends(tail = noDecoder)
    assertTrue(one.head != null)
    assertEquals(null, one.tail)
  }

  @Test fun aFileThatLeavesWhileItsEndsAreReadIsNotKeptAsFailed() {
    val file = folder.newFile()
    val song = LibrarySong(1, file.absolutePath, file.length(), file.lastModified(), LibrarySong.EDGES)
    val reading = ChargingFile.measure(song, { false }, window = { _, _, _ -> file.delete(); error("gone") })
    assertEquals(ChargingReading(FileLoudness.Outcome.Unreadable), reading)
  }

  @Test fun aStoppedEndIsCancelledEvenOnceTheSwitchIsBackOn() {
    val reading = ends(tail = { throw FilePcm.Stop() })
    assertEquals(ChargingReading(FileLoudness.Outcome.Cancelled), reading)
  }

  @Test fun aFailedWholeReadLeavesBothEndsToTheirOwnWindows() {
    val file = folder.newFile()
    val song = LibrarySong(1, file.absolutePath, file.length(), file.lastModified(), LibrarySong.ALL)
    val reading = ChargingFile.measure(song, { false }, whole = { _, _, edges ->
      edges!!.add(ByteBuffer.allocate(16000), PcmEncoding.PCM_16BIT, 8000, 1)
      edges.discard()
      FileLoudness.Outcome.Unmeasurable("broken")
    })
    assertEquals(ChargingReading(FileLoudness.Outcome.Unmeasurable("broken")), reading)
  }

  @Test fun aFailedEndGoesToTheAppAndCountsAsFailed() {
    val list = LibraryToMeasure(folder.root).apply { replace(listOf(song(1).copy(tasks = LibrarySong.TAIL))) }
    val summary = ChargingRun(list, { _, _ -> ChargingReading(null, null, BeatEdge.FAILED) },
      { false }, { 0L }, 1000, enabled = LibrarySong.ALL).run()
    assertEquals(1, summary.failed)
    assertEquals(0, summary.unreadable)
    val kept = LibraryToMeasure(folder.root).results(1).single()
    assertEquals(LibraryResult.Kind.EDGES, kept.kind)
    assertEquals(BeatEdge.FAILED, kept.tail)
  }

  @Test fun unplugDuringTheSecondWindowLeavesThatFileForTheNextRun() {
    val list = LibraryToMeasure(folder.root)
    list.replace(listOf(song(1).copy(tasks = 7), song(2).copy(tasks = 6), song(3)))
    val reads = mutableListOf<Int>()
    var unplug = true
    fun run() = ChargingRun(list, { file, _ ->
      reads += file.tasks
      if (unplug && file.id == 2L) ChargingReading(FileLoudness.Outcome.Cancelled)
      else if (file.tasks == 1) ChargingReading(FileLoudness.Outcome.Measured(-10.0, .9))
      else ChargingReading(if (file.tasks == 7) FileLoudness.Outcome.Measured(-10.0, .9) else null, "first", "last")
    }, { false }, { 0L }, 1000, enabled = LibrarySong.ALL).run()
    assertEquals(ChargingRun.Ended.STOPPED, run().ended)
    assertEquals("last", list.results(10).single().tail)
    unplug = false
    val summary = run()
    assertEquals(listOf(7, 6, 6, 1), reads)
    assertEquals(1, summary.edges)
    assertEquals(1, summary.skipped)
    assertEquals(0, summary.failed)
    assertTrue(ChargingRun.line(summary).contains("beats: 1 measured, 1 skipped, 0 failed"))
  }

  @Test
  fun aRunMeasuresEveryFileInTheListAndKeepsWhatEachGave() {
    val phone = Phone(listOf(1, 2, 3))
    phone.outcomeOf = { if (it == "/Music/2.flac") FileLoudness.Outcome.Unmeasurable("broken") else FileLoudness.Outcome.Measured(-10.0, 0.9) }
    val summary = phone.run()
    assertEquals(ChargingRun.Summary(measured = 2, unmeasurable = 1, unreadable = 0, left = 0, ended = ChargingRun.Ended.DONE), summary)
    assertFalse(summary.again)
    assertEquals(listOf(1L, 2L, 3L), phone.kept)
    assertEquals(
      listOf(LibraryResult.Kind.MEASURED, LibraryResult.Kind.UNMEASURABLE, LibraryResult.Kind.MEASURED),
      phone.list.results(10).map { it.kind },
    )
  }

  @Test
  fun unpluggingStopsTheRunMidFileKeepingTheFilesItFinished() {
    val phone = Phone(listOf(1, 2, 3))
    phone.unplugDuring = "/Music/2.flac"
    val summary = phone.run()
    assertEquals(ChargingRun.Summary(measured = 1, unmeasurable = 0, unreadable = 0, left = 2, ended = ChargingRun.Ended.STOPPED), summary)
    assertEquals(listOf(song(1)), phone.list.results(10).map { it.song })
    // Plugged in again: the next run picks up with the file it stopped in.
    phone.plugged = true
    phone.unplugDuring = null
    phone.measured.clear()
    assertEquals(ChargingRun.Ended.DONE, phone.run().ended)
    assertEquals(listOf("/Music/2.flac", "/Music/3.flac"), phone.measured)
  }

  @Test
  fun aRunEndsWhenItsShareOfTimeIsUpAndTheNextGoesOn() {
    val phone = Phone(listOf(1, 2, 3, 4, 5))
    val summary = phone.run(budgetMs = 2 * 60_000L)
    assertEquals(ChargingRun.Summary(measured = 2, unmeasurable = 0, unreadable = 0, left = 3, ended = ChargingRun.Ended.OUT_OF_TIME), summary)
    assertTrue(summary.again)
    phone.measured.clear()
    phone.clockMs = 0
    assertEquals(3, phone.run().measured)
    assertEquals(listOf("/Music/3.flac", "/Music/4.flac", "/Music/5.flac"), phone.measured)
  }

  @Test
  fun aFileTheQueuesMeasurementStoppedIsMeasuredAgainAfterIt() {
    val phone = Phone(listOf(1, 2))
    phone.queueTakesOver = mutableSetOf("/Music/1.flac")
    assertEquals(2, phone.run().measured)
    assertEquals(listOf("/Music/1.flac", "/Music/1.flac", "/Music/2.flac"), phone.measured)
  }

  @Test
  fun aFileItCantOpenWaitsForTheNextListAndTheRunGoesOn() {
    val phone = Phone(listOf(1, 2))
    phone.outcomeOf = { if (it == "/Music/1.flac") FileLoudness.Outcome.Unreadable else FileLoudness.Outcome.Measured(-10.0, 0.9) }
    assertEquals(ChargingRun.Summary(measured = 1, unmeasurable = 0, unreadable = 1, left = 0, ended = ChargingRun.Ended.DONE), phone.run())
  }

  @Test
  fun withOnlyFilesItCantOpenLeftItGoesIdleUntilTheAppHandsThemOverAgain() {
    val phone = Phone(listOf(1, 2))
    phone.outcomeOf = { FileLoudness.Outcome.Unreadable }
    val first = phone.run()
    assertEquals(ChargingRun.Summary(measured = 0, unmeasurable = 0, unreadable = 2, left = 0, ended = ChargingRun.Ended.DONE), first)
    assertFalse(first.again)
    // Nothing to schedule a job for, before and after the app takes the results in.
    assertEquals(null, phone.list.next())
    phone.list.forget(2)
    assertEquals(null, phone.list.next())
    assertEquals(ChargingRun.Summary(0, 0, 0, 0, ChargingRun.Ended.DONE), phone.run())
    assertEquals(listOf("/Music/1.flac", "/Music/2.flac"), phone.measured)
    // After the next scan or launch the app hands them over again, and they're tried again.
    phone.list.replace(listOf(song(1), song(2)))
    phone.outcomeOf = { FileLoudness.Outcome.Measured(-10.0, 0.9) }
    assertEquals(2, phone.run().measured)
  }

  @Test
  fun aRunWritesOneLineSayingHowManySongsItMeasuredAndNoneOfThem() {
    assertEquals(
      "Charging run measured 12 songs, 1 unmeasurable; 340 left (time's up, going on in the next run)",
      ChargingRun.line(ChargingRun.Summary(12, 1, 0, 340, ChargingRun.Ended.OUT_OF_TIME)),
    )
    assertEquals(
      "Charging run measured 1 song, 2 unreadable; 0 left (nothing left to measure)",
      ChargingRun.line(ChargingRun.Summary(1, 0, 2, 0, ChargingRun.Ended.DONE)),
    )
    assertEquals(
      "Charging run measured 0 songs; 7 left (unplugged)",
      ChargingRun.line(ChargingRun.Summary(0, 0, 0, 7, ChargingRun.Ended.STOPPED), stopped = "unplugged"),
    )
  }
}
