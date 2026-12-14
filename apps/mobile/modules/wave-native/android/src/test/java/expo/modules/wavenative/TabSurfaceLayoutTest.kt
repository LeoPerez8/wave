package expo.modules.wavenative

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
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
import org.robolectric.annotation.GraphicsMode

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

  @Test fun artworkTitleAndArtistKeepTheSameInsetAsTheScrubber() {
    val children = listOf(
      Rect(52, 310, 1028, 1286),
      Rect(52, 1320, 940, 1390),
      Rect(52, 1400, 1028, 1460),
      Rect(52, 1650, 1028, 1770),
    ).map { rect ->
      val view = View(context)
      surface.addView(view, rect.width(), rect.height())
      view.layout(rect.left, rect.top, rect.right, rect.bottom)
      view to rect
    }
    surface.present(true)
    layoutAgain()
    children.forEach { (view, expected) -> assertEquals(expected, view.bounds()) }
  }

  @Test @GraphicsMode(GraphicsMode.Mode.NATIVE)
  fun scrubberCanDrawBothEndpointDotsBeyondItsTouchBounds() {
    val track = object : View(context) {
      override fun onDraw(canvas: Canvas) {
        val paint = Paint().apply { color = Color.CYAN }
        canvas.drawCircle(0f, 20f, 12f, paint)
        canvas.drawCircle(width.toFloat(), 20f, 12f, paint)
      }
    }
    surface.addView(track, 976, 40)
    surface.present(true)
    layoutAgain()
    track.layout(52, 0, 1028, 40)
    val image = Bitmap.createBitmap(1080, 40, Bitmap.Config.ARGB_8888)
    surface.draw(Canvas(image))
    for (centre in listOf(52, 1028)) {
      assertEquals("left half at $centre", Color.CYAN, image.getPixel(centre - 8, 20))
      assertEquals("right half at $centre", Color.CYAN, image.getPixel(centre + 8, 20))
    }
  }
}
