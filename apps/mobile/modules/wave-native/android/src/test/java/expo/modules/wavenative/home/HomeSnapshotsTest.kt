package expo.modules.wavenative.home

import android.os.Looper
import android.os.Process
import expo.modules.wavenative.download.ThreadPriority
import java.time.Duration
import java.util.concurrent.Executor
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class HomeSnapshotsTest {
  private val applied = mutableListOf<Pair<Long, Set<String>>>()
  private val snapshots = HomeSnapshots(Executor { it.run() }, decode = this::snapshot) { next, change, _ ->
    applied += next.revision to change.cardIds
  }

  private fun settle() = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(40))

  private fun snapshot(json: String): HomeViewportSnapshot {
    val (revision, title) = json.split(":")
    val cards = listOf("a", "b").map { id ->
      HomeViewportCard(id, "song", if (id == "a") title else "B", "", null, "Card $id", "Opens $id")
    }
    return HomeViewportSnapshot(revision.toLong(), HomeViewportColors(0, 0, 0, 0, 0), HomeViewportSection("magic", "song", cards))
  }

  @Test fun onlyTheNewestSnapshotIsAppliedWithEveryCardChangedSinceTheLast() {
    snapshots.attached(true)
    snapshots.submit("1:A")
    settle()
    snapshots.submit("2:A2")
    snapshots.submit("3:A2")
    settle()
    assertEquals(listOf(1L to setOf("a", "b"), 3L to setOf("a")), applied)
  }

  @Test fun aDetachedViewAppliesNothingUntilItIsAttachedAgain() {
    snapshots.attached(true)
    snapshots.submit("1:A")
    settle()
    snapshots.attached(false)
    snapshots.submit("2:A2")
    settle()
    assertEquals(listOf(1L), applied.map { it.first })
    snapshots.submit("3:A3")
    settle()
    assertEquals(listOf(1L), applied.map { it.first })
    snapshots.attached(true)
    settle()
    assertEquals(listOf(1L to setOf("a", "b"), 3L to setOf("a")), applied)
  }

  @Test fun theSharedWorkerRunsAtBackgroundPriority() {
    val worker = ThreadPriority.worker("wave-test-worker")
    val priority = worker.submit<Int> { Process.getThreadPriority(Process.myTid()) }.get(5, TimeUnit.SECONDS)
    assertEquals(Process.THREAD_PRIORITY_BACKGROUND, priority)
    assertTrue(worker.submit<Boolean> { Thread.currentThread().isDaemon }.get(5, TimeUnit.SECONDS))
    worker.shutdown()
  }
}
