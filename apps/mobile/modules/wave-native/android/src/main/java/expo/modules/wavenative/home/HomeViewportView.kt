package expo.modules.wavenative.home

import android.content.Context
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import expo.modules.wavenative.menu.NativeMenuCommand
import expo.modules.wavenative.menu.NativeMenus
import java.util.concurrent.Executors

/**
 * React's handle on one [HomeShelf]. A snapshot is decoded and diffed on Home's decoder thread;
 * the UI thread only applies the newest accepted one, with every card changed since the last it
 * applied, so a skipped intermediate snapshot never leaves a card unbound.
 */
class HomeViewportView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true
  private val onAction by EventDispatcher()
  private val onWindow by EventDispatcher()
  private val onTiming by EventDispatcher()
  private val host = HomeViewportHost()
  private val main = Handler(Looper.getMainLooper())
  private val lock = Any()
  private var pending: Pending? = null
  private var sequence = 0L
  private val shelf = HomeShelf(context, object : HomeShelf.Listener {
    override fun action(cardId: String, action: String, revision: Long, command: NativeMenuCommand?) {
      val event = mutableMapOf<String, Any>("requestId" to (++sequence).toDouble(), "revision" to revision.toDouble(),
        "cardId" to cardId, "action" to action)
      if (command != null) {
        event["item"] = command.item
        event["menuRevision"] = command.revision.toDouble()
        event["menuAction"] = command.action
        event["gesture"] = command.gesture.toDouble()
      }
      onAction(event)
    }

    override fun window(first: Int) = onWindow(mapOf("first" to first))

    override fun timing(event: Map<String, Any>) = onTiming(event)
  }, menus = { view ->
    // React Native's views may wrap their Activity's context.
    NativeMenus.hostOf(view) ?: appContext.currentActivity?.takeUnless { it.isFinishing || it.isDestroyed }?.let(NativeMenus::host)
  })

  init { addView(shelf, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)) }

  fun setSnapshot(json: String?) {
    if (json == null) return
    decoder.execute {
      val started = System.nanoTime()
      val next = HomeViewportJson.decode(json) ?: return@execute
      val change = host.publish(next) ?: return@execute
      val decodeMs = (System.nanoTime() - started) / 1e6
      val schedule = synchronized(lock) {
        val waiting = pending
        pending = Pending(next, waiting?.change?.let { HomeViewportChange(it.section || change.section, it.cardIds + change.cardIds) } ?: change,
          (waiting?.decodeMs ?: 0.0) + decodeMs)
        waiting == null
      }
      if (schedule) main.post {
        val applying = synchronized(lock) { pending.also { pending = null } } ?: return@post
        val applied = System.nanoTime()
        shelf.publish(applying.snapshot, applying.change)
        // The publish's cost on each side of the bridge, for #2254: one event per applied snapshot.
        onTiming(mapOf("publish" to applying.snapshot.revision.toDouble(), "gesture" to 0.0,
          "decodeMs" to applying.decodeMs, "applyMs" to (System.nanoTime() - applied) / 1e6))
      }
    }
  }

  /** The newest accepted snapshot not yet applied, every card changed since the last applied, and their decode time. */
  private class Pending(val snapshot: HomeViewportSnapshot, val change: HomeViewportChange, val decodeMs: Double)

  private companion object {
    val decoder = Executors.newSingleThreadExecutor { runnable ->
      Thread(runnable, "wave-home-decode").apply { isDaemon = true }
    }
  }
}
