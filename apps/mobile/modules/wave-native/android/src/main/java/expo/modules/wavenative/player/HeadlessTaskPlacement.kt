package expo.modules.wavenative.player

/**
 * Which runtime context the `WaveService` headless task runs in, for [JsRuntime]. A reload (an
 * OTA update applied, a dev reload) brings a new context whose timers stop once the Activity
 * pauses unless the task runs there too, so the task follows each new context while an owner
 * wants the runtime (#2080).
 *
 * [C] is React Native's `ReactContext`, kept generic so the decision is testable without it.
 */
class HeadlessTaskPlacement<C : Any>(
  private val owners: RuntimeOwners,
  /** Starts the task in a context and returns its id. */
  private val start: (C) -> Int,
  /** Whether the task with that id still runs in that context. */
  private val isRunning: (C, Int) -> Boolean,
  /** Ends the task with that id in that context. */
  private val finish: (C, Int) -> Unit,
) {
  private var context: C? = null
  private var taskId: Int? = null

  /** A context is ready (the first, or one after a reload): the task runs in it while wanted. */
  fun place(context: C) {
    if (!owners.isWanted()) return
    val id = taskId
    if (id != null && this.context === context && isRunning(context, id)) return
    taskId = start(context)
    this.context = context
  }

  /** No owner wants the runtime any more: the task ends. */
  fun end() {
    if (owners.isWanted()) return
    val id = taskId ?: return
    val context = this.context
    taskId = null
    this.context = null
    if (context != null && isRunning(context, id)) finish(context, id)
  }

  /** The task's state against the runtime's [current] context, for the screen-off probe. */
  fun describe(current: C?, describeRunning: (C, Int) -> String): String {
    val id = taskId ?: return "no headless task"
    val context = context ?: return "headless task $id without a context"
    val stale = if (current != null && current !== context) " in an old context" else ""
    return "headless task${stale} ${describeRunning(context, id)}"
  }
}
