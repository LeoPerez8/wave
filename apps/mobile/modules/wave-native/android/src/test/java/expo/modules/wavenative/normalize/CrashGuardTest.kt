package expo.modules.wavenative.normalize

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class CrashGuardTest {
  @get:Rule
  val folder = TemporaryFolder()

  private val day = CrashGuard.HOLD_MS
  private val dir by lazy { File(folder.root, "guard") }
  private var clock = 1_000_000L
  private var version = 1L

  /** Native crashes Android recorded: the process and when. */
  private val crashes = mutableListOf<Pair<Int, Long>>()

  /** Wave started as process [pid]. */
  private fun start(pid: Int) = CrashGuard(dir, version, pid, { clock }) { process, since ->
    crashes.firstOrNull { it.first == process && it.second >= since }?.second
  }

  private fun file(name: String) = File(folder.root, name).apply { if (!exists()) writeText(name) }.path

  /** Wave, as [pid], ends while it measures [path]: in a native crash when Android says so. */
  private fun endsMeasuring(pid: Int, path: String, nativeCrash: Boolean) {
    val guard = start(pid)
    val mark = File(dir, CrashGuard.MARK_FILE)
    var left = ByteArray(0)
    guard.around(path) { left = mark.readBytes() }
    clock += 1_000
    // What the process would have left behind.
    mark.writeBytes(left)
    if (nativeCrash) crashes += pid to clock
  }

  @Test fun aNativeCrashWhileMeasuringHoldsTheBackgroundForADay() {
    endsMeasuring(10, file("bad"), nativeCrash = true)
    clock += 5_000
    assertEquals(day - 5_000, start(11).leftMs())
    clock += day - 5_001
    assertEquals(1, start(12).leftMs())
    clock += 1
    assertEquals(0, start(13).leftMs())
  }

  @Test fun anyOtherEndHoldsNothing() {
    // Killed for memory, by the user, by a reboot: Android has no native crash for that process.
    endsMeasuring(10, file("song"), nativeCrash = false)
    // One of another process, and one of an older process that had the same number.
    crashes += 9 to clock
    crashes += 10 to clock - 500_000
    val guard = start(11)
    assertEquals(0, guard.leftMs())
    assertEquals(0, guard.crashes(file("song")))
  }

  @Test fun aCrashWhileNothingWasMeasuredHoldsNothing() {
    start(10).around(file("song")) { }
    assertFalse(File(dir, CrashGuard.MARK_FILE).exists())
    crashes += 10 to clock
    assertEquals(0, start(11).leftMs())
  }

  @Test fun aFailedMeasurementLeavesNoMark() {
    runCatching { start(10).around(file("song")) { error("broken") } }
    crashes += 10 to clock
    assertEquals(0, start(11).leftMs())
  }

  @Test fun theMarkIsReadBeforeTheNextSongsReplacesIt() {
    endsMeasuring(10, file("bad"), nativeCrash = true)
    val guard = start(11)
    guard.around(file("good")) { }
    assertEquals(1, guard.crashes(file("bad")))
    assertEquals(0, guard.crashes(file("good")))
    assertTrue(guard.leftMs() > 0)
  }

  @Test fun theQueueLeavesOutOnlyTheSongThatCrashed() {
    val bad = file("bad")
    endsMeasuring(10, bad, nativeCrash = true)
    assertTrue(start(11).leavesOut(bad))
    assertFalse(start(11).leavesOut(file("good")))
    clock += day
    assertFalse(start(12).leavesOut(bad))
    // Twice is enough: not again until the file or Wave changes.
    endsMeasuring(12, bad, nativeCrash = true)
    clock += 30 * day
    assertTrue(start(13).leavesOut(bad))
    File(bad).writeText("another file")
    assertFalse(start(13).leavesOut(bad))
  }

  @Test fun aNewWaveTriesEverythingAgain() {
    val bad = file("bad")
    endsMeasuring(10, bad, nativeCrash = true)
    clock += day
    endsMeasuring(11, bad, nativeCrash = true)
    assertEquals(2, start(12).crashes(bad))
    version = 2
    val guard = start(13)
    assertEquals(0, guard.crashes(bad))
    assertEquals("the crash was this minute, under the old version", day, guard.leftMs())
  }

  @Test fun aClockSetBackDoesntHoldForLonger() {
    endsMeasuring(10, file("bad"), nativeCrash = true)
    start(11).leftMs()
    clock -= 30 * day
    assertEquals(0, start(12).leftMs())
  }

  @Test fun aFolderThatCantBeWrittenDoesntStopMeasuring() {
    dir.writeText("a file where the folder should be")
    assertEquals(7, start(10).around(file("song")) { 7 })
    assertEquals(0, start(11).leftMs())
  }
}
