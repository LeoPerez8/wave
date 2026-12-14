package expo.modules.wavenative

import android.content.Context
import java.lang.ref.WeakReference
import android.view.MotionEvent
import androidx.activity.OnBackPressedCallback
import androidx.activity.OnBackPressedDispatcherOwner
import expo.modules.kotlin.viewevent.EventDispatcher
import android.view.View
import android.view.accessibility.AccessibilityEvent
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/** The same UI-thread update controls drawing, touch and the accessibility tree.
 * INVISIBLE preserves layout and the scroll position of an attached child. */
class TabSurface(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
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

  init { present(false) }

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
    syncFocus(shown)
    visibility = next
    syncBack()
    if (shown && isAttachedToWindow) sendAccessibilityEvent(AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED)
  }

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    if (!active || visibility != View.VISIBLE) return false
    if (event.actionMasked == MotionEvent.ACTION_DOWN) scroll?.interrupt()
    return super.dispatchTouchEvent(event)
  }
}
