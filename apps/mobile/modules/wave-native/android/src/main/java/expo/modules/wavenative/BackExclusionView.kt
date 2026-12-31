package expo.modules.wavenative

import android.content.Context
import android.graphics.Rect
import android.os.Build
import android.view.View
import androidx.annotation.Keep

/**
 * Keeps Android's Back gesture off its own box and nowhere else: a drag from a handle at the
 * screen's edge is the handle's (#3358). Android leaves out what is hidden or off the screen.
 *
 * Expo finds the constructor by reflection. R8 keeps an ExpoView's; a plain View's needs [Keep].
 */
@Keep
class BackExclusionView(context: Context) : View(context) {
  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    super.onLayout(changed, left, top, right, bottom)
    // Before Android 10 there is no Back gesture.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
    systemGestureExclusionRects = listOf(Rect(0, 0, right - left, bottom - top))
  }
}
