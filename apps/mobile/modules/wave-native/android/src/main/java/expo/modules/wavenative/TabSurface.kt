package expo.modules.wavenative

import android.content.Context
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
  private val onSurfaceBack by EventDispatcher()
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
    back?.remove()
    back = null
    super.onDetachedFromWindow()
  }

  private fun syncBack() {
    if (!handlesBack || !isAttachedToWindow || visibility != View.VISIBLE) {
      back?.remove()
      back = null
      return
    }
    if (back != null) return
    val owner = appContext.currentActivity as? OnBackPressedDispatcherOwner ?: return
    val callback = object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        // Consume repeats until the closing surface leaves. Only one close is emitted.
        if (!handlesBack) return
        handlesBack = false
        onSurfaceBack(emptyMap<String,Any>())
      }
    }
    back = callback
    owner.onBackPressedDispatcher.addCallback(callback)
  }

  fun present(shown: Boolean) {
    val next = if (shown) View.VISIBLE else View.INVISIBLE
    if (visibility == next) return
    if (!shown) findFocus()?.clearFocus()
    importantForAccessibility = if (shown) IMPORTANT_FOR_ACCESSIBILITY_AUTO else IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    visibility = next
    syncBack()
    if (shown && isAttachedToWindow) sendAccessibilityEvent(AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED)
  }

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    if (visibility != View.VISIBLE) return false
    if (event.actionMasked == MotionEvent.ACTION_DOWN) scroll?.interrupt()
    return super.dispatchTouchEvent(event)
  }
}
