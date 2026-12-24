package expo.modules.wavenative.appearance

import android.app.Activity
import android.content.res.Configuration
import android.util.Log
import android.view.View
import android.view.View.MeasureSpec
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.core.util.Consumer
import com.facebook.react.ReactRootView
import com.facebook.react.bridge.ReactContext
import com.facebook.react.uimanager.DisplayMetricsHolder

/** TRIAL for #2776, removed with the probe. `debug.wave.text` = order | nudge | off. */
class TextSizeTrial(private val react: ReactContext, private val tell: () -> Unit) {
  private var on: Activity? = null
  private var scale = react.resources.configuration.fontScale
  private val listener = Consumer<Configuration> { config ->
    if (config.fontScale != scale) {
      scale = config.fontScale
      val how = mode()
      val surface = on?.findViewById<View>(android.R.id.content)?.let(::surfaceIn)
      Log.i("WaveTextProbe", "TRIAL $how surface=${surface?.width}x${surface?.height}")
      if (how != "off" && surface != null) {
        DisplayMetricsHolder.initDisplayMetrics(react)
        val height = if (how == "nudge") surface.height - 1 else surface.height
        surface.forceLayout()
        surface.measure(
          MeasureSpec.makeMeasureSpec(surface.width, MeasureSpec.EXACTLY),
          MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY),
        )
        surface.requestLayout()
        tell()
      }
    }
  }

  fun follow(activity: Activity?) {
    if (activity === on || activity !is ComponentActivity) return
    (on as? ComponentActivity)?.removeOnConfigurationChangedListener(listener)
    on = activity
    activity.addOnConfigurationChangedListener(listener)
  }

  companion object {
    fun mode(): String =
      Class.forName("android.os.SystemProperties").getMethod("get", String::class.java, String::class.java)
        .invoke(null, "debug.wave.text", "off") as String

    private fun surfaceIn(view: View): ReactRootView? {
      if (view is ReactRootView) return view
      if (view is ViewGroup) for (i in 0 until view.childCount) surfaceIn(view.getChildAt(i))?.let { return it }
      return null
    }
  }
}
