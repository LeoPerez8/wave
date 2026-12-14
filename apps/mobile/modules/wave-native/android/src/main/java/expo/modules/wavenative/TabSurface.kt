package expo.modules.wavenative

import android.content.Context
import android.view.MotionEvent
import android.view.View
import android.view.accessibility.AccessibilityEvent
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/** The same UI-thread update controls drawing, touch and the accessibility tree.
 * INVISIBLE preserves layout and the scroll position of an attached child. */
class TabSurface(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  init { present(false) }

  fun present(shown: Boolean) {
    val next = if (shown) View.VISIBLE else View.INVISIBLE
    if (visibility == next) return
    if (!shown) findFocus()?.clearFocus()
    importantForAccessibility = if (shown) IMPORTANT_FOR_ACCESSIBILITY_AUTO else IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    visibility = next
    if (shown && isAttachedToWindow) sendAccessibilityEvent(AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED)
  }

  override fun dispatchTouchEvent(event: MotionEvent): Boolean =
    visibility == View.VISIBLE && super.dispatchTouchEvent(event)
}
