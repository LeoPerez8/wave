package expo.modules.wavenative.appearance

import android.content.ComponentCallbacks
import android.content.res.Configuration
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.Spanned
import android.text.style.AbsoluteSizeSpan
import android.util.Log
import android.view.View
import android.view.ViewTreeObserver
import android.widget.TextView
import com.facebook.react.bridge.ReactContext
import com.facebook.react.uimanager.DisplayMetricsHolder
import com.facebook.react.uimanager.StateWrapper
import com.facebook.react.uimanager.UIManagerHelper

/**
 * PROBE for #2776, not for release: remove before review. Logs under `WaveTextProbe`:
 *
 * - `SIZES` when the three sources of a text's size change, sampled at each config callback, layout
 *   and draw: the application's and the activity's font scale and density, and React Native's
 *   `DisplayMetricsHolder`, which turns sp into px as a text's state is mounted.
 * - `SCAN` a while after a change: every mounted text, hidden tabs' detached ones included, counted by
 *   the multiplier its Fabric state was laid out at (`state`) and the scale its glyphs are drawn at (`drawn`).
 *
 * All access to React Native's internals is by reflection, so a failure is logged, never thrown.
 */
class TextSizeProbe(private val react: ReactContext) : ComponentCallbacks {
  private val main = Handler(Looper.getMainLooper())
  private var last = ""
  private var watched: View? = null
  private var change = 0

  private val onLayout = ViewTreeObserver.OnGlobalLayoutListener { sizes("layout") }
  private val onDraw = ViewTreeObserver.OnPreDrawListener { sizes("draw"); true }

  init {
    react.applicationContext.registerComponentCallbacks(this)
    main.post(::watch)
  }

  private fun watch() {
    val root = react.currentActivity?.window?.decorView
    if (root == null) {
      main.postDelayed(::watch, 500)
      return
    }
    watched = root
    root.viewTreeObserver.addOnGlobalLayoutListener(onLayout)
    root.viewTreeObserver.addOnPreDrawListener(onDraw)
    sizes("start")
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    change++
    val of = change
    say("CHANGE $of process callback, fontScale=${newConfig.fontScale} dpi=${newConfig.densityDpi}")
    sizes("process")
    // Late enough not to move the race being watched.
    for (after in SCANS_MS) main.postDelayed({ if (of == change) scan("change $of +${after}ms") }, after)
  }

  @Deprecated("Deprecated in Java") override fun onLowMemory() = Unit

  private fun sizes(at: String) {
    val app = react.applicationContext.resources
    val activity = react.currentActivity?.resources
    val held = DisplayMetricsHolder.getScreenDisplayMetrics()
    val now =
      "app=${app.configuration.fontScale}@${app.displayMetrics.density} " +
        "activity=${activity?.configuration?.fontScale}@${activity?.displayMetrics?.density} " +
        "holder=${held.scaledDensity / held.density}@${held.density}"
    if (now == last) return
    last = now
    say("SIZES at $at: $now")
  }

  private fun scan(at: String) {
    try {
      val counts = sortedMapOf<String, Int>()
      val examples = mutableMapOf<String, String>()
      for (state in viewStates()) {
        val view = field(state, "view") as? TextView ?: continue
        val spans = (view.text as? Spanned)?.getSpans(0, view.text.length, AbsoluteSizeSpan::class.java)
        val px = spans?.maxOfOrNull { it.size } ?: continue
        val base =
          (field(state, "stateWrapper") as? StateWrapper)
            ?.stateDataMapBuffer?.getMapBuffer(ATTRIBUTED_STRING)?.getMapBuffer(BASE_ATTRIBUTES)
            ?: continue
        val density = view.resources.displayMetrics.density
        val drawn = px / (base.getDouble(FONT_SIZE) * density)
        val key =
          "state=%.2f drawn=%.1f window=%s".format(
            base.getDouble(FONT_SIZE_MULTIPLIER), drawn, if (view.isAttachedToWindow) "in" else "out",
          )
        counts[key] = (counts[key] ?: 0) + 1
        examples.getOrPut(key) { "#${view.id} '${view.text.take(24)}' ${view.width}x${view.height}" }
      }
      say("SCAN $at [$last] ${counts.size} kinds")
      for ((key, count) in counts) say("SCAN   $count x $key e.g. ${examples[key]}")
    } catch (e: Exception) {
      Log.w(TAG, "SCAN failed", e)
    }
  }

  private fun viewStates(): List<Any> {
    val fabric = UIManagerHelper.getUIManager(react, FABRIC) ?: return emptyList()
    val surfaces = field(field(fabric, "mMountingManager")!!, "surfaceIdToManager") as Map<*, *>
    return surfaces.values.filterNotNull().flatMap { surface ->
      val values = field(field(surface, "tagToViewState")!!, "values") as Array<*>
      values.filterNotNull()
    }
  }

  private fun field(of: Any, name: String): Any? {
    var type: Class<*>? = of.javaClass
    while (type != null) {
      type.declaredFields.firstOrNull { it.name == name }?.let {
        it.isAccessible = true
        return it.get(of)
      }
      type = type.superclass
    }
    throw NoSuchFieldException("${of.javaClass.name}.$name")
  }

  private fun say(line: String) = Log.i(TAG, "${SystemClock.uptimeMillis()} $line")

  fun close() {
    react.applicationContext.unregisterComponentCallbacks(this)
    main.post {
      main.removeCallbacksAndMessages(null)
      watched?.viewTreeObserver?.removeOnGlobalLayoutListener(onLayout)
      watched?.viewTreeObserver?.removeOnPreDrawListener(onDraw)
    }
  }

  private companion object {
    const val TAG = "WaveTextProbe"
    const val FABRIC = 2
    const val ATTRIBUTED_STRING = 0
    const val BASE_ATTRIBUTES = 4
    const val FONT_SIZE = 4
    const val FONT_SIZE_MULTIPLIER = 5
    val SCANS_MS = longArrayOf(1_500, 7_000)
  }
}
