package expo.modules.wavenative.party

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import java.io.ByteArrayOutputStream

/** A cover as the guests' page shows it. */
internal object PartyThumbnail {
  /** 56 px on a 3x screen (`partySession.ts` asks YouTube Music for this size). */
  const val SIDE = 168

  /** The most pixels decoded. Only an image over four times longer than wide loses sharpness to it. */
  private const val MAX_PIXELS = 4 * SIDE * SIDE * 4

  /** [image]'s centre square as a JPEG of [SIDE] px, never enlarged; null when it isn't an image. */
  fun jpeg(image: ByteArray): ByteArray? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(image, 0, image.size, bounds)
    val (width, height) = bounds.outWidth to bounds.outHeight
    val shorter = minOf(width, height)
    if (shorter <= 0) return null
    val options = BitmapFactory.Options().apply {
      inSampleSize = 1
      while (
        shorter / inSampleSize / 2 >= SIDE ||
        (width / inSampleSize).toLong() * (height / inSampleSize) > MAX_PIXELS
      ) inSampleSize *= 2
    }
    val bitmap = BitmapFactory.decodeByteArray(image, 0, image.size, options) ?: return null
    val side = minOf(bitmap.width, bitmap.height)
    val scale = minOf(1f, SIDE.toFloat() / side)
    val square = Bitmap.createBitmap(
      bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side,
      Matrix().apply { setScale(scale, scale) }, true,
    )
    if (square !== bitmap) bitmap.recycle()
    return ByteArrayOutputStream().also {
      square.compress(Bitmap.CompressFormat.JPEG, 80, it)
      square.recycle()
    }.toByteArray()
  }
}
