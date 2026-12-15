package expo.modules.wavenative

import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.widget.ScrollView
import androidx.recyclerview.widget.RecyclerView
import androidx.savedstate.SavedStateRegistryOwner
import androidx.savedstate.findViewTreeSavedStateRegistryOwner
import java.util.Collections
import java.util.WeakHashMap

/** Do not consume the saved position against an intermediate Home layout. */
internal class TabAnchor(private var wanted: Int?) {
  fun restore(max: Int): Int? {
    val y = wanted ?: return null
    if (y > max) return null
    wanted = null
    return y
  }

  fun interrupt() { wanted = null }
  val waiting get() = wanted != null
}

/** Activity-scoped numeric offsets only. No references to a row, tab or Activity
 * survive eviction. The router still decides which tab a link or launch shows. */
private object Positions {
  private const val KEY = "wave.tab.positions"

  /** One Activity's offsets and its attached tabs, held weakly: saving reads the shown ones. */
  class Scope(val state: Bundle) {
    val tabs: MutableSet<TabScroll> = Collections.newSetFromMap(WeakHashMap())
  }

  private val scopes = WeakHashMap<SavedStateRegistryOwner, Scope>()

  fun of(owner: SavedStateRegistryOwner): Scope = scopes.getOrPut(owner) {
    val registry = owner.savedStateRegistry
    val scope = Scope(registry.consumeRestoredStateForKey(KEY) ?: Bundle())
    // A tab still showing when Android saves (before it may kill the backgrounded app) has had
    // no hide to capture it: read its offset now, once, instead of following every scroll.
    registry.registerSavedStateProvider(KEY) {
      scope.tabs.toList().forEach(TabScroll::captureShown)
      Bundle(scope.state)
    }
    scope
  }
}

/** Captures only at a tab lifecycle boundary. Layout observation is attached to the root and
 * resolved scroll container, so unrelated window layout and scroll activity is never observed. */
internal class TabScroll(private val root: View, private val route: String) :
  View.OnAttachStateChangeListener, View.OnLayoutChangeListener {
  private var scope: Positions.Scope? = null
  private val state: Bundle? get() = scope?.state
  private var target: ScrollView? = null
  private var content: View? = null
  private var anchor = TabAnchor(null)

  init {
    root.addOnAttachStateChangeListener(this)
    root.addOnLayoutChangeListener(this)
    if (root.isAttachedToWindow) onViewAttachedToWindow(root)
  }

  override fun onViewAttachedToWindow(v: View) {
    val owner = root.findViewTreeSavedStateRegistryOwner() ?: return
    val positions = Positions.of(owner)
    scope = positions
    positions.tabs.add(this)
    anchor = TabAnchor(positions.state.getInt(route, -1).takeIf { it >= 0 })
    resolve()
  }

  override fun onViewDetachedFromWindow(v: View) {
    capture()
    clearTarget()
    leave()
  }

  fun dispose() {
    capture()
    root.removeOnAttachStateChangeListener(this)
    root.removeOnLayoutChangeListener(this)
    clearTarget()
    leave()
  }

  private fun leave() {
    scope?.tabs?.remove(this)
    scope = null
  }

  /** Saving state: a hidden tab keeps what its hide captured, so only a shown one is read. */
  internal fun captureShown() {
    if (root.isShown) capture()
  }

  /** Called by the native tab host before it makes this surface invisible. */
  fun capture() {
    if (anchor.waiting) return
    val view = target ?: return
    state?.putInt(route, view.scrollY.coerceAtLeast(0))
  }

  fun onShown() = resolve()

  fun interrupt() {
    if (anchor.waiting) anchor.interrupt()
  }

  override fun onLayoutChange(
    view: View, left: Int, top: Int, right: Int, bottom: Int,
    oldLeft: Int, oldTop: Int, oldRight: Int, oldBottom: Int,
  ) {
    if (view === root) resolve() else restore()
  }

  private fun vertical(view: View): ScrollView? {
    if (view.visibility != View.VISIBLE) return null
    if (view is ScrollView) return view
    // Paged native lists own their stable row id and offset (#2211).
    if (view is RecyclerView) return null
    if (view is ViewGroup) {
      for (index in 0 until view.childCount) vertical(view.getChildAt(index))?.let { return it }
    }
    return null
  }

  private fun resolve() {
    if (!root.isShown) return
    val view = vertical(root) ?: return
    if (view === target) {
      restore()
      return
    }
    clearTarget()
    target = view
    content = view.getChildAt(0)
    view.addOnLayoutChangeListener(this)
    content?.addOnLayoutChangeListener(this)
    restore()
  }

  private fun restore() {
    val view = target?.takeIf { it.isShown } ?: return
    if (!anchor.waiting || view.height == 0) return
    val height = view.getChildAt(0)?.height ?: return
    val max = (height - view.height + view.paddingTop + view.paddingBottom).coerceAtLeast(0)
    val y = anchor.restore(max) ?: return
    view.scrollTo(0, y)
  }

  private fun clearTarget() {
    target?.removeOnLayoutChangeListener(this)
    content?.removeOnLayoutChangeListener(this)
    target = null
    content = null
  }
}
