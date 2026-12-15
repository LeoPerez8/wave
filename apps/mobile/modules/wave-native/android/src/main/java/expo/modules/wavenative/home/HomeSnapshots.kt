package expo.modules.wavenative.home

import android.os.Handler
import android.os.Looper
import expo.modules.wavenative.download.ThreadPriority
import java.util.concurrent.Executor

/**
 * Home's snapshot pipeline for one shelf. A snapshot is decoded and diffed on [worker]; the UI
 * thread applies only the newest accepted one, with every card changed since the last it applied,
 * so a skipped intermediate snapshot never leaves a card unbound. Nothing is applied while the
 * view is detached: the newest waits for [attached].
 */
internal class HomeSnapshots(
  private val worker: Executor = DECODER,
  private val decode: (String) -> HomeViewportSnapshot? = HomeViewportJson::decode,
  private val apply: (snapshot: HomeViewportSnapshot, change: HomeViewportChange, decodeMs: Double) -> Unit,
) {
  private val host = HomeViewportHost()
  private val main = Handler(Looper.getMainLooper())
  private val lock = Any()
  private var pending: Pending? = null
  private var posted = false
  @Volatile private var live = false
  private val drain = Runnable {
    if (!live) {
      synchronized(lock) { posted = false }
      return@Runnable
    }
    val applying = synchronized(lock) { posted = false; pending.also { pending = null } } ?: return@Runnable
    apply(applying.snapshot, applying.change, applying.decodeMs)
  }

  /** Decodes [json] off the UI thread and applies it there if it is still the newest. */
  fun submit(json: String) = worker.execute {
    val started = System.nanoTime()
    val next = decode(json) ?: return@execute
    val change = host.publish(next) ?: return@execute
    val decodeMs = (System.nanoTime() - started) / 1e6
    val schedule = synchronized(lock) {
      val waiting = pending
      pending = Pending(next, waiting?.change?.let { HomeViewportChange(it.section || change.section, it.cardIds + change.cardIds) } ?: change,
        (waiting?.decodeMs ?: 0.0) + decodeMs)
      !posted.also { posted = true }
    }
    if (schedule) main.post(drain)
  }

  /** The view joined ([now]) or left its window, on the UI thread: a snapshot left waiting is applied on joining. */
  fun attached(now: Boolean) {
    live = now
    if (!now) return
    val schedule = synchronized(lock) { pending != null && !posted.also { posted = true } }
    if (schedule) main.post(drain)
  }

  private class Pending(val snapshot: HomeViewportSnapshot, val change: HomeViewportChange, val decodeMs: Double)

  private companion object {
    val DECODER: Executor by lazy { ThreadPriority.worker("wave-home-decode") }
  }
}
