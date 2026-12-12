package expo.modules.wavenative.player

import org.junit.Assert.assertEquals
import org.junit.Test

class HeadlessTaskPlacementTest {
  private class Context(val name: String)

  private class Tasks {
    val started = mutableListOf<String>()
    val finished = mutableListOf<String>()
    val running = mutableMapOf<Int, Context>()
    private var next = 1

    fun placement(owners: RuntimeOwners) = HeadlessTaskPlacement<Context>(
      owners,
      start = { context ->
        started += context.name
        next.also { running[it] = context; next += 1 }
      },
      isRunning = { context, id -> running[id] === context },
      finish = { context, id -> finished += context.name; running.remove(id) },
    )
  }

  @Test fun aReloadsContextGetsTheTaskWhileAnOwnerWantsIt() {
    val owners = RuntimeOwners().apply { acquire(PlaybackRuntimeHold.OWNER) }
    val tasks = Tasks()
    val placement = tasks.placement(owners)
    val first = Context("first")
    placement.place(first)
    // The OTA update reloads the bundle into a new context; playback still holds the runtime.
    val reloaded = Context("reloaded")
    placement.place(reloaded)
    assertEquals(listOf("first", "reloaded"), tasks.started)
    // The task now runs in the reloaded context, which keeps JS timers going with the screen off.
    assertEquals(mapOf(2 to reloaded), tasks.running.filterValues { it === reloaded })
    assertEquals("headless task running", placement.describe(reloaded) { _, _ -> "running" })
  }

  @Test fun theSameContextIsNotStartedTwice() {
    val owners = RuntimeOwners().apply { acquire("auto") }
    val tasks = Tasks()
    val placement = tasks.placement(owners)
    val context = Context("one")
    placement.place(context)
    placement.place(context)
    assertEquals(listOf("one"), tasks.started)
  }

  @Test fun aContextWithoutOwnersGetsNoTask() {
    val tasks = Tasks()
    tasks.placement(RuntimeOwners()).place(Context("unwanted"))
    assertEquals(emptyList<String>(), tasks.started)
  }

  @Test fun theTaskEndsWhenTheLastOwnerLetsGo() {
    val owners = RuntimeOwners().apply { acquire(PlaybackRuntimeHold.OWNER); acquire("downloads") }
    val tasks = Tasks()
    val placement = tasks.placement(owners)
    placement.place(Context("one"))
    owners.release(PlaybackRuntimeHold.OWNER); placement.end()
    assertEquals(emptyList<String>(), tasks.finished)
    owners.release("downloads"); placement.end()
    assertEquals(listOf("one"), tasks.finished)
  }

  @Test fun theProbeNamesATaskLeftInAnOldContext() {
    val owners = RuntimeOwners().apply { acquire(PlaybackRuntimeHold.OWNER) }
    val placement = Tasks().placement(owners)
    val first = Context("first")
    placement.place(first)
    assertEquals("headless task running", placement.describe(first) { _, _ -> "running" })
    assertEquals(
      "headless task in an old context running",
      placement.describe(Context("reloaded")) { _, _ -> "running" },
    )
  }
}
