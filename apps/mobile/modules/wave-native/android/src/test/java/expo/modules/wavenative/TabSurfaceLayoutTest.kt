package expo.modules.wavenative

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.view.View
import android.view.View.MeasureSpec
import android.widget.FrameLayout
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

  @Test fun returningFromQueueKeepsArtworkTitleArtistAndAlbumAlignedWithTheScrubber() {
    val pane = FrameLayout(context)
    surface.addView(pane, 976, 1600)
    val children = listOf(
      Rect(0, 310, 976, 1286), // cover
      Rect(0, 1320, 888, 1390), // title beside Favorite
      Rect(0, 1400, 976, 1460), // artist
      Rect(0, 1470, 976, 1530), // album
    ).map { rect ->
      val view = View(context)
      pane.addView(view, FrameLayout.LayoutParams(rect.width(), rect.height()).apply {
        topMargin = rect.top
      })
      view to rect
    }
    val scrubber = View(context)
    surface.addView(scrubber, 976, 120)
    surface.present(true)
    layoutAgain()
    pane.layout(52, 0, 1028, 1600)
    scrubber.layout(52, 1650, 1028, 1770)
    repeat(2) {
      surface.activate(false)
      surface.present(false)
      surface.present(true)
      surface.activate(true)
      layoutAgain()
      assertEquals(Rect(52, 1650, 1028, 1770), scrubber.bounds())
      children.forEach { (view, expected) ->
        val bounds = view.bounds()
        surface.offsetDescendantRectToMyCoords(pane, bounds)
        assertEquals(scrubber.left, bounds.left)
        assertEquals(expected.top, bounds.top)
        assertEquals(expected.width(), bounds.width())
      }
    }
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

  // #3358: the page slides left by its own width as the player's cover goes to the Queue's header.
  @Test @GraphicsMode(GraphicsMode.Mode.NATIVE)
  fun aCoverOnItsWayToTheQueueIsDrawnPastThePagesEdge() {
    val window = FrameLayout(context).apply { clipChildren = false }
    val cover = View(context).apply { setBackgroundColor(Color.CYAN) }
    window.addView(surface, 1080, 2000)
    surface.addView(cover, 160, 160)
    surface.present(true)
    window.measure(MeasureSpec.makeMeasureSpec(1080, MeasureSpec.EXACTLY),
      MeasureSpec.makeMeasureSpec(2000, MeasureSpec.EXACTLY))
    window.layout(0, 0, 1080, 2000)
    cover.layout(52, 40, 212, 200)
    surface.translationX = -972f
    cover.translationX = 972f
    val image = Bitmap.createBitmap(1080, 2000, Bitmap.Config.ARGB_8888)
    window.draw(Canvas(image))
    // The page ends at 108: the cover shows whole, on both sides of it.
    assertEquals(Color.CYAN, image.getPixel(60, 100))
    assertEquals(Color.CYAN, image.getPixel(200, 100))
  }
}
