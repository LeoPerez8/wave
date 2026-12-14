package expo.modules.wavenative

import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.widget.ScrollView
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import androidx.savedstate.SavedStateRegistryOwner
import androidx.savedstate.findViewTreeSavedStateRegistryOwner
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
  private val scopes = WeakHashMap<SavedStateRegistryOwner, Bundle>()

  fun of(owner: SavedStateRegistryOwner): Bundle = scopes.getOrPut(owner) {
    val registry = owner.savedStateRegistry
    val state = registry.consumeRestoredStateForKey(KEY) ?: Bundle()
    registry.registerSavedStateProvider(KEY) { Bundle(state) }
    state
  }
}

internal class TabScroll(private val root: View, private val route: String) :
  View.OnAttachStateChangeListener, ViewTreeObserver.OnGlobalLayoutListener,
  ViewTreeObserver.OnScrollChangedListener {
  private var state: Bundle? = null
  private var target: View? = null
  private var anchor = TabAnchor(null)
  private var observer: ViewTreeObserver? = null

  init {
    root.addOnAttachStateChangeListener(this)
    if (root.isAttachedToWindow) onViewAttachedToWindow(root)
  }

  override fun onViewAttachedToWindow(v: View) {
    val owner = root.findViewTreeSavedStateRegistryOwner() ?: return
    val positions = Positions.of(owner)
    state = positions
    anchor = TabAnchor(positions.getInt(route, -1).takeIf { it >= 0 })
    observer = root.viewTreeObserver.also {
      it.addOnGlobalLayoutListener(this)
      it.addOnScrollChangedListener(this)
    }
  }

  override fun onViewDetachedFromWindow(v: View) {
    observer?.takeIf { it.isAlive }?.let {
      it.removeOnGlobalLayoutListener(this)
      it.removeOnScrollChangedListener(this)
    }
    observer = null
    target = null
    state = null
  }

  fun dispose() {
    root.removeOnAttachStateChangeListener(this)
    onViewDetachedFromWindow(root)
  }

  fun interrupt() {
    if (!anchor.waiting) return
    anchor.interrupt()
    onScrollChanged()
  }

  private fun vertical(view: View): View? {
    if (view.visibility != View.VISIBLE) return null
    if (view is ScrollView) return view
    if (view is RecyclerView && view.layoutManager?.canScrollVertically() == true) return view
    if (view is ViewGroup) {
      for (index in 0 until view.childCount) vertical(view.getChildAt(index))?.let { return it }
    }
    return null
  }

  override fun onGlobalLayout() {
    if (!root.isShown) return
    val view = target?.takeIf { it.isShown } ?: vertical(root)?.also { target = it } ?: return
    if (!anchor.waiting || view.height == 0) return
    when (view) {
      is ScrollView -> {
        val height = view.getChildAt(0)?.height ?: return
        val y = anchor.restore(height - view.height + view.paddingTop + view.paddingBottom) ?: return
        view.scrollTo(0, y)
      }
      is RecyclerView -> {
        val manager = view.layoutManager as? LinearLayoutManager ?: return
        val first = anchor.restore(manager.itemCount - 1) ?: return
        manager.scrollToPositionWithOffset(first, state?.getInt("$route.top") ?: 0)
      }
    }
  }

  override fun onScrollChanged() {
    if (anchor.waiting || !root.isShown) return
    val positions = state ?: return
    when (val view = target) {
      is ScrollView -> positions.putInt(route, view.scrollY.coerceAtLeast(0))
      is RecyclerView -> {
        val manager = view.layoutManager as? LinearLayoutManager ?: return
        val first = manager.findFirstVisibleItemPosition()
        val row = manager.findViewByPosition(first) ?: return
        positions.putInt(route, first)
        positions.putInt("$route.top", manager.getDecoratedTop(row) - view.paddingTop)
      }
    }
  }
}
