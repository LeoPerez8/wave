package expo.modules.wavenative.appearance

import android.content.Context
import android.content.res.Configuration
import android.util.TypedValue

/**
 * The size in dp Android draws text of 0 to [largest] sp at, one per whole sp, at [fontScale].
 * Android 14 and later enlarge big text by less than the scale, by a curve only Android knows. Read
 * as React Native converts its texts (`PixelUtil`), at the scale JS was told rather than the
 * phone's now.
 */
fun drawnTextSizes(context: Context, fontScale: Float, largest: Int): List<Double> {
  val scaled = Configuration(context.resources.configuration).apply { this.fontScale = fontScale }
  val metrics = context.createConfigurationContext(scaled).resources.displayMetrics
  return (0..largest).map { sp ->
    TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp.toFloat(), metrics).toDouble() / metrics.density
  }
}
