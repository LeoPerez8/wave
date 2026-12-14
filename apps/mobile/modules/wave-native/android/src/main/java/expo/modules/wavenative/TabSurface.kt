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
import android.view.accessibility.AccessibilityEvent
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/** The same UI-thread update controls drawing, touch and the accessibility tree.
 * INVISIBLE preserves layout and the scroll position of an attached child. */
class TabSurface(context: Context, appContext: AppContext) : ExpoView(context, appContext), ReactPointerEventsView {
  companion object {
    // ReactActivity handles legacy Back keys before AndroidX's dispatcher.
    // Both paths consult the same attached surface on the main thread.
    private var owner: WeakReference<TabSurface>? = null

    fun hardwareBack(context: Context): Boolean {
      val surface = owner?.get() ?: return false
      if (surface.appContext.currentActivity !== context || !surface.isShown || !surface.handlesBack) return false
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
    present(false)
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
    if (!handlesBack || !isAttachedToWindow || visibility != View.VISIBLE) {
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
    syncFocus(visibility == View.VISIBLE)
  }

  private fun syncFocus(shown: Boolean) {
    val reachable = shown && active
    if (!reachable) findFocus()?.clearFocus()
    importantForAccessibility = if (reachable) IMPORTANT_FOR_ACCESSIBILITY_AUTO else IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
  }

  fun present(shown: Boolean) {
    val next = if (shown) View.VISIBLE else View.INVISIBLE
    if (visibility == next) return
    if (!shown) scroll?.capture()
    syncFocus(shown)
    visibility = next
    if (shown) scroll?.onShown()
    syncBack()
    if (shown && isAttachedToWindow) sendAccessibilityEvent(AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED)
  }

  // React Native picks the JS target independently of Android's dispatchTouchEvent.
  // Exclude the entire hidden subtree so a closed player cannot win that hit test.
  override val pointerEvents: PointerEvents
    get() = if (active && visibility == View.VISIBLE) PointerEvents.AUTO else PointerEvents.NONE

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    if (pointerEvents == PointerEvents.NONE) return false
    if (event.actionMasked == MotionEvent.ACTION_DOWN) scroll?.interrupt()
    return super.dispatchTouchEvent(event)
  }
}
