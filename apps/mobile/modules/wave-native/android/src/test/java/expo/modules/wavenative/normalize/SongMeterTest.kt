package expo.modules.wavenative.normalize

import java.io.File
import java.util.Collections
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class SongMeterTest {
  private val thread = Executors.newSingleThreadExecutor()
  private val job = Executors.newSingleThreadExecutor()
  private val measuring = Collections.synchronizedList(mutableListOf<String>())
  private val loud = FileLoudness.Outcome.Measured(-8.0, 1.0)

  // Files named "slow…" are measured until they're cancelled or [release]d.
  private val started = mutableMapOf<String, CountDownLatch>()
  private val release = CountDownLatch(1)

  private val meter = SongMeter(
    measure = { path, isCancelled ->
      measuring += path
      started[path]?.countDown()
      if (path.startsWith("slow")) {
        while (!isCancelled() && !release.await(1, TimeUnit.MILLISECONDS)) Unit
        if (isCancelled()) FileLoudness.Outcome.Cancelled else loud
      } else {
        loud
      }
    },
    thread = thread,
  )

  @get:Rule
  val folder = TemporaryFolder()

  @Test
  fun aDecodeIsMarkedAndASongThatCrashedWaveIsntMeasuredForTheQueue() {
    val mark = File(folder.root, CrashGuard.MARK_FILE)
    val marked = mutableListOf<Boolean>()
    fun meter(pid: Int) = SongMeter({ _, _ -> marked += mark.exists(); loud }, thread, CrashGuard(folder.root, 1, pid, { 0 }) { _, _ -> 0 })
    val song = folder.newFile().path
    fun SongMeter.queue(path: String) = ArrayBlockingQueue<FileLoudness.Outcome>(1).also { forQueue(path, it::put) }.poll(5, TimeUnit.SECONDS)
    assertEquals(loud, meter(1).queue(song))
    assertEquals(loud, meter(1).forLibrary(song) { false })
    assertEquals(listOf(true, true), marked)
    assertFalse(mark.exists())
    // The process ends in a native crash while it measures the song.
    CrashGuard(folder.root, 1, 1, { 0 }) { _, _ -> 0 }.around(song) { mark.copyTo(File(folder.root, "left")) }
    File(folder.root, "left").renameTo(mark)
    val after = meter(2)
    assertEquals(FileLoudness.Outcome.Unreadable, after.queue(song))
    assertEquals(loud, after.queue(folder.newFile().path))
    assertEquals(3, marked.size)
  }

  @After
  fun stop() {
    release.countDown()
    thread.shutdownNow()
    job.shutdownNow()
  }

  private fun startedOn(path: String) = CountDownLatch(1).also { started[path] = it }

  @Test
  fun theQueuesMeasurementStopsTheLibrarysAndGoesFirst() {
    val libraryStarted = startedOn("slow library")
    val library = job.submit<FileLoudness.Outcome?> { meter.forLibrary("slow library") { false } }
    assertTrue(libraryStarted.await(5, TimeUnit.SECONDS))
    val answers = ArrayBlockingQueue<FileLoudness.Outcome>(1)
    meter.forQueue("queue") { answers.put(it) }
    // Stopped for the queue: to be measured again, so nothing of it is kept.
    assertNull(library.get(5, TimeUnit.SECONDS))
    assertEquals(loud, answers.poll(5, TimeUnit.SECONDS))
    assertEquals(listOf("slow library", "queue"), measuring.toList())
    assertEquals(loud, meter.forLibrary("library") { false })
  }

  @Test
  fun aLibraryFileWaitsForTheQueuesMeasurementsAskedBeforeIt() {
    val queueStarted = startedOn("slow queue")
    val answers = ArrayBlockingQueue<FileLoudness.Outcome>(2)
    meter.forQueue("slow queue") { answers.put(it) }
    meter.forQueue("queue") { answers.put(it) }
    assertTrue(queueStarted.await(5, TimeUnit.SECONDS))
    val library = job.submit<FileLoudness.Outcome?> { meter.forLibrary("library") { false } }
    release.countDown()
    assertEquals(loud, library.get(5, TimeUnit.SECONDS))
    assertEquals(listOf("slow queue", "queue", "library"), measuring.toList())
  }

  @Test
  fun theJobStoppingStopsItsMeasurement() {
    val libraryStarted = startedOn("slow library")
    val stop = CountDownLatch(1)
    val library = job.submit<FileLoudness.Outcome?> { meter.forLibrary("slow library") { stop.count == 0L } }
    assertTrue(libraryStarted.await(5, TimeUnit.SECONDS))
    stop.countDown()
    assertEquals(FileLoudness.Outcome.Cancelled, library.get(5, TimeUnit.SECONDS))
  }

  @Test
  fun cancellingTheQueuesMeasurementStopsIt() {
    val queueStarted = startedOn("slow queue")
    val answers = ArrayBlockingQueue<FileLoudness.Outcome>(1)
    meter.forQueue("slow queue") { answers.put(it) }
    assertTrue(queueStarted.await(5, TimeUnit.SECONDS))
    meter.cancelQueue()
    assertEquals(FileLoudness.Outcome.Cancelled, answers.poll(5, TimeUnit.SECONDS))
  }
}
