package expo.modules.wavenative

import android.content.Context
import java.lang.ref.WeakReference
import android.view.MotionEvent
import androidx.activity.OnBackPressedCallback
import androidx.activity.OnBackPressedDispatcherOwner
import com.facebook.react.uimanager.PointerEvents
import com.facebook.react.uimanager.ReactPointerEventsView
import expo.modules.kotlin.viewevent.EventDispatcher
import android.view.View
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/** The same UI-thread update controls drawing, touch and the accessibility tree.
 * INVISIBLE preserves layout and the scroll position of an attached child.
 * A surface that draws while hidden ([drawHidden], the player) stays VISIBLE out of sight
 * instead, so Android records it before its first presentation (#2237); hidden, it still takes
 * no touch, no Back and no accessibility focus. */
class TabSurface(context: Context, appContext: AppContext) : ExpoView(context, appContext), ReactPointerEventsView {
  companion object {
    // ReactActivity handles legacy Back keys before AndroidX's dispatcher.
    // Both paths consult the same attached surface on the main thread.
    private var owner: WeakReference<TabSurface>? = null

    fun hardwareBack(context: Context): Boolean {
      val surface = owner?.get() ?: return false
      if (surface.appContext.currentActivity !== context || !surface.isShown || !surface.reachable || !surface.handlesBack) return false
      surface.emitBack()
      return true
    }
  }

  private fun emitBack() {
    onSurfaceBack(emptyMap<String, Any>())
  }

  private val onSurfaceBack by EventDispatcher()
  private var active = true
  private var handlesBack = false
  private var presented = false
  private var drawsHidden = false

  // What Fabric last asked for. Its layout pass sets VISIBLE on every insert and every
  // display none→flex, after the props of the same commit: a tab mounted already hidden, or one
  // whose layout changes after it hid, would draw over the tab in front and take its touches
  // (#2346). Fabric may still hide a surface, never show one that is not presented.
  private var requested = View.VISIBLE

  // Presented, as far as touch, Back and focus go. Only a surface drawn while hidden can be
  // VISIBLE without being presented.
  private val reachable get() = visibility == View.VISIBLE && (presented || !drawsHidden)
  private var back: OnBackPressedCallback? = null

  private var scroll: TabScroll? = null

  // Only routed tabs opt in. Player surfaces have neither observers nor saved offsets.
  fun restoreRoute(route: String?) {
    scroll?.dispose()
    scroll = route?.let { TabScroll(this, it) }
  }

  init {
    // The scrubber draws half a thumb beyond each end of its inset touch area.
    clipChildren = false
    // ExpoView clips what it draws to its own box unless this is off too, which cut the player's
    // cover and lines on their way to the Queue's header at their page's edge (#3358).
    clipToPadding = false
    syncFocus(false)
    showAsPresented()
  }

  // Fabric positions the overlapping pages and their insets. ExpoView inherits
  // LinearLayout, whose next layout pass would stack them from the origin.
  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit

  fun handleBack(enabled: Boolean) {
    handlesBack = enabled
    syncBack()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    syncBack()
  }

  override fun onDetachedFromWindow() {
    releaseBack()
    super.onDetachedFromWindow()
  }

  private fun releaseBack() {
    if (owner?.get() === this) owner = null
    back?.remove()
    back = null
  }

  private fun syncBack() {
    if (!handlesBack || !isAttachedToWindow || !reachable) {
      releaseBack()
      return
    }
    if (back != null) return
    val activity = appContext.currentActivity as? OnBackPressedDispatcherOwner ?: return
    val callback = object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() = emitBack()
    }
    back = callback
    owner = WeakReference(this)
    activity.onBackPressedDispatcher.addCallback(callback)
  }

  fun activate(enabled: Boolean) {
    active = enabled
    syncFocus(reachable)
  }

  private fun syncFocus(shown: Boolean) {
    val reachable = shown && active
    if (!reachable) findFocus()?.clearFocus()
    importantForAccessibility = if (reachable) IMPORTANT_FOR_ACCESSIBILITY_AUTO else IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
  }

  override fun setVisibility(visibility: Int) {
    requested = visibility
    showAsPresented()
  }

  private fun showAsPresented() {
    val next = when {
      requested != View.VISIBLE -> requested
      presented || drawsHidden -> View.VISIBLE
      else -> View.INVISIBLE
    }
    if (visibility == next) return
    super.setVisibility(next)
    syncBack()
  }

  fun present(shown: Boolean) {
    if (presented == shown) return
    if (!shown) scroll?.capture()
    presented = shown
    syncFocus(shown)
    showAsPresented()
    if (shown) scroll?.onShown()
    syncBack()
    // Android reports the new accessibility (and a tab's visibility) as a window-content change
    // itself: an explicit event here only doubled each open, close and page turn (#2247).
  }

  fun drawHidden(enabled: Boolean) {
    if (drawsHidden == enabled) return
    drawsHidden = enabled
    showAsPresented()
  }

  // React Native picks the JS target independently of Android's dispatchTouchEvent.
  // Exclude the entire hidden subtree so a closed player cannot win that hit test.
  override val pointerEvents: PointerEvents
    get() = if (active && reachable) PointerEvents.AUTO else PointerEvents.NONE

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    if (pointerEvents == PointerEvents.NONE) return false
    if (event.actionMasked == MotionEvent.ACTION_DOWN) scroll?.interrupt()
    return super.dispatchTouchEvent(event)
  }
}
