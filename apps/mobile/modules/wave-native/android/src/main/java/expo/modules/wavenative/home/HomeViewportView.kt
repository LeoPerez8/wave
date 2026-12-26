package expo.modules.wavenative.home

import android.content.Context
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import expo.modules.wavenative.menu.NativeMenuCommand
import expo.modules.wavenative.menu.NativeMenus

/**
 * React's handle on one [HomeShelf]. Snapshots go through [HomeSnapshots]: decoded and diffed
 * off the UI thread, the newest applied while the view is in a window. Timing crosses the bridge
 * only when JavaScript asks for it ([timing], a perf build).
 */
class HomeViewportView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true
  private val onAction by EventDispatcher()
  private val onWindow by EventDispatcher()
  private val onMenuOpen by EventDispatcher()
  private val onTiming by EventDispatcher()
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

    override fun menuOpened(cardId: String) = onMenuOpen(mapOf("cardId" to cardId))

    override fun timing(event: Map<String, Any>) = onTiming(event)
  }, menus = { view -> NativeMenus.hostOf(view, appContext.currentActivity) })
  private val snapshots = HomeSnapshots { snapshot, change, decodeMs ->
    val applied = System.nanoTime()
    shelf.publish(snapshot, change)
    // The publish's cost on each side of the bridge, for #2254: one event per applied snapshot.
    if (shelf.timed) onTiming(mapOf("publish" to snapshot.revision.toDouble(), "gesture" to 0.0,
      "decodeMs" to decodeMs, "applyMs" to (System.nanoTime() - applied) / 1e6))
  }

  /** Whether the shelf reports its publishes and menu marks to JavaScript: only perf builds do. */
  var timing: Boolean
    get() = shelf.timed
    set(value) { shelf.timed = value }

  init { addView(shelf, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)) }

  fun setSnapshot(json: String?) {
    if (json != null) snapshots.submit(json)
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    snapshots.attached(true)
  }

  override fun onDetachedFromWindow() {
    snapshots.attached(false)
    super.onDetachedFromWindow()
  }
}
