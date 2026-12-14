package expo.modules.wavenative

import android.graphics.Rect
import android.view.View
import android.view.View.MeasureSpec
import expo.modules.kotlin.AppContext
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class TabSurfaceLayoutTest {
  private val context = RuntimeEnvironment.getApplication()
  private val surface = TabSurface(context, mock(AppContext::class.java))

  private fun View.bounds() = Rect(left, top, right, bottom)

  private fun layoutAgain() {
    surface.requestLayout()
    surface.measure(MeasureSpec.makeMeasureSpec(1080, MeasureSpec.EXACTLY),
      MeasureSpec.makeMeasureSpec(2000, MeasureSpec.EXACTLY))
    surface.layout(0, 0, 1080, 2000)
  }

  @Test fun queueKeepsBothGuttersWhenAndroidLaysOutThePageAgain() {
    val queue = View(context)
    surface.addView(queue, 976, 2000)
    surface.present(true)
    layoutAgain()
    // Fabric places the list between the page gutters on the Galaxy S24+.
    queue.layout(52, 0, 1028, 2000)
    layoutAgain()
    assertEquals(Rect(52, 0, 1028, 2000), queue.bounds())
  }

  @Test fun reopeningPreservesThePlayerAndQueueAsOverlappingPages() {
    val pages = List(2) { View(context).also { surface.addView(it, 1080, 1800) } }
    surface.present(true)
    layoutAgain()
    pages.forEach { it.layout(0, 200, 1080, 2000) }
    surface.present(false)
    surface.present(true)
    layoutAgain()
    pages.forEach { assertEquals(Rect(0, 200, 1080, 2000), it.bounds()) }
  }
}
