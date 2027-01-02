package com.horcrux.svg

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.util.DisplayMetrics
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.Dynamic
import com.facebook.react.bridge.DynamicFromObject
import com.facebook.react.bridge.JavaOnlyArray
import com.facebook.react.bridge.ReactContext
import com.facebook.react.uimanager.DisplayMetricsHolder
import kotlin.math.ceil
import kotlin.math.floor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.mockito.Mockito.withSettings
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** #3487: a row's icon has the pixels react-native-svg's own path view paints, with no tolerance. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class IconPainterTest {
  private class Icon(val name: String, val stroke: Float, vararg val paths: String)

  // Tabler's filled star and downloaded mark, and outlines whose strokes cross.
  private val icons = listOf(
    Icon("star", 0f, "M8.243 7.34l-6.38 .925l-.113 .023a1 1 0 0 0 -.44 1.684l4.622 4.499l-1.09 6.355l-.013 .11a1 1 0 0 0 1.464 .944l5.706 -3l5.693 3l.1 .046a1 1 0 0 0 1.352 -1.1l-1.091 -6.355l4.624 -4.5l.078 -.085a1 1 0 0 0 -.633 -1.62l-6.38 -.926l-2.852 -5.78a1 1 0 0 0 -1.794 0l-2.853 5.78z"),
    Icon("downloaded", 0f, "M17 3.34a10 10 0 1 1 -14.995 8.984l-.005 -.324l.005 -.324a10 10 0 0 1 14.995 -8.336zm-5 3.66a1 1 0 0 0 -1 1v5.585l-2.293 -2.292l-.094 -.083a1 1 0 0 0 -1.32 1.497l4 4c.028 .028 .057 .054 .094 .083l.092 .064l.098 .052l.081 .034l.113 .034l.112 .02l.117 .006l.115 -.007l.114 -.02l.142 -.044l.113 -.054l.111 -.071a.939 .939 0 0 0 .112 -.097l4 -4l.083 -.094a1 1 0 0 0 -1.497 -1.32l-2.293 2.291v-5.584l-.007 -.117a1 1 0 0 0 -.993 -.883z"),
    Icon("fileOff", 1.5f, "M3 3l18 18", "M7 3h7l5 5v7m0 4a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-14"),
    Icon("cloud", 1.5f, "M19 18a3.5 3.5 0 0 0 0 -7h-1a5 4.5 0 0 0 -11 -2a4.6 4.4 0 0 0 -2.1 8.4", "M12 13l0 9", "M9 19l3 3l3 -3"),
    Icon("plus", 1.75f, "M12 5l0 14", "M5 12l14 0"),
  )

  /** React's flags at their Kotlin defaults: its own are in a library this machine can't load. */
  @Before fun flags() {
    val tests = Class.forName("com.facebook.react.internal.featureflags.ReactNativeFeatureFlagsForTests")
    tests.getMethod("setUp").invoke(tests.getField("INSTANCE").get(null))
  }

  /** A path tells React where it was drawn; no one listens here. The interface is closed to Kotlin. */
  private fun host(): ReactContext = mock(
    BridgeReactContext::class.java,
    withSettings().useConstructor(RuntimeEnvironment.getApplication())
      .extraInterfaces(Class.forName("com.facebook.react.uimanager.events.EventDispatcherProvider"))
      .defaultAnswer { if (it.method.name == "getEventDispatcher") null else it.callRealMethod() },
  )

  /** The view tree react-native-svg mounts for a Tabler icon, drawn on a screen of its size. */
  private fun reference(icon: Icon, ink: Int, width: Int, height: Int, density: Float): Bitmap {
    // react-native-svg reads the screen's density as it makes a view.
    DisplayMetricsHolder.setScreenDisplayMetrics(DisplayMetrics().apply { this.density = density })
    val host = host()
    val svg = SvgView(host).apply {
      setVbWidth(24f)
      setVbHeight(24f)
      setAlign("xMidYMid")
      setMeetOrSlice(0)
    }
    val group = GroupView(host)
    svg.addView(group)
    for (d in icon.paths) group.addView(PathView(host).apply {
      setD(d)
      val brush = DynamicFromObject(JavaOnlyArray.of(0, ink))
      if (icon.stroke > 0f) {
        setFill(null as Dynamic?)
        setStroke(brush)
        setStrokeWidth(DynamicFromObject(icon.stroke.toDouble()))
        setStrokeLinecap(1)
        setStrokeLinejoin(1)
      } else {
        setFill(brush)
      }
    })
    svg.layout(0, 0, width, height)
    val screen = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    svg.draw(Canvas(screen))
    return screen
  }

  private fun Bitmap.pixels() = IntArray(width * height).also { getPixels(it, 0, width, 0, 0, width, height) }

  @Test fun everyIconSizeAndInkMatchesReactNativeSvg() {
    for (icon in icons) for (density in listOf(2.75f, 3f, 3.5f)) for (dp in listOf(12, 13, 14, 18, 20, 24, 30)) {
      for (ink in listOf(Color.WHITE, Color.BLACK, 0xFFE8743B.toInt(), 0x80336699.toInt())) {
        // React rounds each edge to the screen's grid, so a side of 38.5 px is 38 or 39.
        val width = floor(dp * density).toInt()
        val height = ceil(dp * density).toInt()
        val now = IconPainter.paint(icon.paths.toList(), icon.stroke, ink, width, height, density).pixels()
        val before = reference(icon, ink, width, height, density).pixels()
        val off = now.indices.count { now[it] != before[it] }
        assertEquals("${icon.name} $dp dp at $density, pixels off", 0, off)
        assertTrue("${icon.name} drew nothing", now.any { Color.alpha(it) > 0 })
      }
    }
  }
}
