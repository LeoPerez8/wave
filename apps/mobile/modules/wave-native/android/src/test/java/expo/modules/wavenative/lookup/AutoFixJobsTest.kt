package expo.modules.wavenative.lookup

import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.os.Looper
import java.time.Duration
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** #2928: when Android may run Wave's own fixes with Wave closed, and how a run starts and ends. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class AutoFixJobsTest {
  private val app = RuntimeEnvironment.getApplication()
  private val scheduler = app.getSystemService(JobScheduler::class.java)
  private val heard = mutableListOf<Boolean>()
  private var finished = 0

  private fun pending(): JobInfo? = scheduler.allPendingJobs.singleOrNull()
  private fun settle() = shadowOf(Looper.getMainLooper()).idle()
  private fun start() = AutoFixJobs.started(app) { finished++ }

  @Before
  fun listen() {
    AutoFixJobs.onChange = heard::add
  }

  @After
  fun end() {
    AutoFixJobs.done(null)
    AutoFixJobs.schedule(app, false)
    settle()
    AutoFixJobs.onChange = null
  }

  @Test
  fun `the job needs a charger, an unmetered network and room, and outlives a reboot`() {
    AutoFixJobs.schedule(app, true)
    settle()
    val job = pending()!!
    assertTrue(job.isRequireCharging)
    assertEquals(JobInfo.NETWORK_TYPE_UNMETERED, job.networkType)
    assertTrue(job.isRequireStorageNotLow)
    assertTrue(job.isPersisted)
  }

  @Test
  fun `asking again keeps the job's wait, and turning lookups off takes it back`() {
    start()
    AutoFixJobs.done(6 * HOUR_MS)
    AutoFixJobs.schedule(app, true)
    settle()
    assertEquals(6 * HOUR_MS, pending()!!.minLatencyMillis)
    AutoFixJobs.schedule(app, false)
    settle()
    assertNull(pending())
  }

  @Test
  fun `a run waits for JS, which ends it once`() {
    start()
    assertTrue(AutoFixJobs.waiting())
    assertEquals(listOf(false), heard)
    AutoFixJobs.done(null)
    AutoFixJobs.done(HOUR_MS)
    settle()
    assertFalse(AutoFixJobs.waiting())
    assertEquals(1, finished)
    assertNull(pending())
  }

  @Test
  fun `a run Android stops tells JS, and what JS says after it changes nothing`() {
    start()
    AutoFixJobs.stopped()
    AutoFixJobs.done(HOUR_MS)
    settle()
    assertEquals(listOf(false, true), heard)
    assertEquals(0, finished)
    assertNull(pending())
  }

  @Test
  fun `lookups turned off and on again during a run leave a job scheduled, whoever ends it`() {
    for (end in listOf({ AutoFixJobs.done(null) }, { AutoFixJobs.stopped(takenBack = true) })) {
      start()
      AutoFixJobs.schedule(app, false)
      AutoFixJobs.schedule(app, true)
      settle()
      end()
      AutoFixJobs.done(null)
      settle()
      assertFalse(AutoFixJobs.waiting())
      assertEquals(FIRST_MS, pending()!!.minLatencyMillis)
    }
  }

  @Test
  fun `lookups turned off during a run leave no job, whoever ends it`() {
    for (end in listOf({ AutoFixJobs.done(HOUR_MS) }, { AutoFixJobs.stopped(takenBack = true) })) {
      start()
      AutoFixJobs.schedule(app, true)
      AutoFixJobs.schedule(app, false)
      settle()
      end()
      settle()
      assertNull(pending())
    }
  }

  @Test
  fun `a run JS never ends is given up before Android's ten minutes`() {
    start()
    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMinutes(9))
    assertFalse(AutoFixJobs.waiting())
    assertEquals(1, finished)
    assertEquals(HOUR_MS, pending()!!.minLatencyMillis)
  }

  private companion object {
    const val HOUR_MS = 60 * 60_000L
    const val FIRST_MS = 10 * 60_000L
  }
}
