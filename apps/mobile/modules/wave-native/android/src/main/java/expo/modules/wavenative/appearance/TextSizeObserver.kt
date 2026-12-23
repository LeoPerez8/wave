package expo.modules.wavenative.appearance

import android.content.ComponentCallbacks
import android.content.Context
import android.content.res.Configuration

/**
 * Hears Android's text size change while Wave runs. The activity handles the change in place
 * (`plugins/sizeChanges.ts`), and React Native then draws its texts again at once, but tells JS,
 * which sizes the rows, only at the next resume. The quick settings' text size and split screen
 * change it with Wave in front, where no resume follows.
 */
class TextSizeObserver(context: Context, private val changed: () -> Unit) : ComponentCallbacks {
  private val application = context.applicationContext
  private var fontScale = application.resources.configuration.fontScale

  init {
    application.registerComponentCallbacks(this)
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    if (newConfig.fontScale == fontScale) return
    fontScale = newConfig.fontScale
    changed()
  }

  @Deprecated("Deprecated in Java")
  override fun onLowMemory() = Unit

  fun close() {
    application.unregisterComponentCallbacks(this)
  }
}
