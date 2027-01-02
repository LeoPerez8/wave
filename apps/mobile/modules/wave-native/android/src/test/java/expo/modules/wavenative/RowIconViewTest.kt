package expo.modules.wavenative

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class RowIconViewTest {
  private val square = listOf("M4 4h16v16h-16z")

  private fun icon(ink: Int, side: Int = 24) = RowIconView(RuntimeEnvironment.getApplication()).apply {
    paths = square
    this.ink = ink
    layout(0, 0, side, side)
  }

  private fun RowIconView.centre(): Int {
    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    draw(Canvas(bitmap))
    return bitmap.getPixel(width / 2, height / 2)
  }

  @Test fun aRowTakesItsNewColourAndSize() {
    val icon = icon(Color.RED)
    assertEquals(Color.RED, icon.centre())
    icon.ink = Color.GREEN
    assertEquals(Color.GREEN, icon.centre())
    icon.layout(0, 0, 48, 48)
    assertEquals(Color.GREEN, icon.centre())
  }

  @Test fun iconsThatLookAlikeShareOneBitmap() {
    val look = RowIconView.Look(square, 0f, Color.RED, 24, 24, 1f)
    assertSame(RowIconView.painted(look), RowIconView.painted(look.copy(paths = square.toList())))
    assertNotSame(RowIconView.painted(look), RowIconView.painted(look.copy(ink = Color.BLUE)))
    assertNotSame(RowIconView.painted(look), RowIconView.painted(look.copy(width = 25)))
  }

  @Test fun aHundredRowsPaintTheirIconOnce() {
    val before = RowIconView.paints
    val icons = List(100) { icon(Color.MAGENTA) }
    repeat(2) { icons.forEach { it.invalidate(); it.centre() } }
    assertEquals(before + 1, RowIconView.paints)
  }

  @Test fun anotherDensityPaintsItsOwnBitmap() {
    val look = RowIconView.Look(square, 0f, Color.RED, 24, 24, 1f)
    assertNotSame(RowIconView.painted(look), RowIconView.painted(look.copy(density = 2f)))
  }

  @Test fun anIconWithNothingToDrawIsEmptyAndSaysNothing() {
    val icon = icon(Color.RED).apply { paths = emptyList() }
    assertEquals(0, icon.centre())
    assertFalse(icon.isImportantForAccessibility)
  }
}
