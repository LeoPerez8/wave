package expo.modules.wavenative

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.util.LruCache
import android.view.View
import androidx.annotation.Keep
import androidx.annotation.UiThread
import com.horcrux.svg.IconPainter

/**
 * One icon of a list's row (#3487), drawn from a bitmap every icon of its drawing, size and colour
 * shares.
 *
 * Expo finds the constructor by reflection. R8 keeps an ExpoView's; a plain View's needs [Keep].
 */
@Keep
class RowIconView(context: Context) : View(context) {
  var paths: List<String> = emptyList()
    set(value) = change(field != value) { field = value }
  var stroke = 0f
    set(value) = change(field != value) { field = value }
  var ink = 0
    set(value) = change(field != value) { field = value }

  private inline fun change(changed: Boolean, set: () -> Unit) {
    if (!changed) return
    set()
    invalidate()
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    if (paths.isEmpty() || width < 1 || height < 1) return
    val look = Look(paths, stroke, ink, width, height, resources.displayMetrics.density)
    canvas.drawBitmap(painted(look), 0f, 0f, PAINT)
  }

  // A single bitmap fades the same without a layer of its own, as react-native-svg's view does.
  override fun hasOverlappingRendering() = false

  internal data class Look(
    val paths: List<String>,
    val stroke: Float,
    val ink: Int,
    val width: Int,
    val height: Int,
    val density: Float,
  )

  internal companion object {
    private val PAINT = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)

    /** Some 300 row marks on a 3x screen. A bitmap dropped here stays while a view still draws it. */
    private const val KEPT_BYTES = 2 * 1024 * 1024
    private val kept = object : LruCache<Look, Bitmap>(KEPT_BYTES) {
      override fun sizeOf(key: Look, value: Bitmap) = value.allocationByteCount
    }

    /** Bitmaps painted so far. */
    val paints get() = kept.putCount()

    // From `onDraw` alone: one thread, so a look is never painted twice at once.
    @UiThread
    fun painted(look: Look): Bitmap = kept[look] ?: with(look) {
      IconPainter.paint(paths, stroke, ink, width, height, density)
    }.also { kept.put(look, it) }
  }
}
