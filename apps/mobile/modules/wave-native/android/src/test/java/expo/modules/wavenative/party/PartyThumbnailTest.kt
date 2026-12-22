package expo.modules.wavenative.party

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import java.io.ByteArrayOutputStream
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class PartyThumbnailTest {
  /** Blue with a centred red square. */
  private fun image(width: Int, height: Int): ByteArray {
    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    val side = minOf(width, height).toFloat()
    Canvas(bitmap).apply {
      drawColor(Color.BLUE)
      drawRect((width - side) / 2, (height - side) / 2, (width + side) / 2, (height + side) / 2, Paint().apply { color = Color.RED })
    }
    return ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
  }

  private fun thumbnail(width: Int, height: Int): Bitmap {
    val jpeg = PartyThumbnail.jpeg(image(width, height))!!
    return BitmapFactory.decodeByteArray(jpeg, 0, jpeg.size)
  }

  @Test fun aCoverIsSharpAt56PixelsOnA3xScreenAndNeverEnlarged() {
    for (size in listOf(300, 640, 168)) {
      val cover = thumbnail(size, size)
      assertEquals(168 to 168, cover.width to cover.height)
    }
    assertEquals(120, thumbnail(120, 120).width)
  }

  @Test fun aVideoThumbnailIsCutToItsCentreSquare() {
    val cover = thumbnail(320, 180)
    assertEquals(168 to 168, cover.width to cover.height)
    for (x in listOf(4, 84, 163)) assertTrue(Color.red(cover.getPixel(x, 84)) > 200)
  }

  @Test fun anExtremelyLongImageIsNotDecodedWhole() {
    // Halved, 4000 x 100 fits the limit. Whole, its centre square would be 168 px.
    for ((width, height) in listOf(8000 to 200, 200 to 8000)) assertEquals(100, thumbnail(width, height).width)
  }

  @Test fun somethingElseIsNoCover() = assertNull(PartyThumbnail.jpeg("<html>".toByteArray()))
}
