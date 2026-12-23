package expo.modules.wavenative.artwork

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import expo.modules.wavenative.log.WaveLog
import java.io.File
import java.io.IOException

/**
 * Playlist mosaics drawn as one image into [mosaics], from the covers in [artwork]. A mosaic's
 * file is named by its covers and size, so changed covers make another file; the ones unused
 * longest go once the folder takes over [maxBytes].
 * [download] finds an online cover's file, fetching it if needed: only Android Auto's mosaics have one.
 */
class MosaicStore(
  private val artwork: File,
  private val mosaics: File,
  private val download: (List<String>) -> File?,
  private val maxBytes: Long = MAX_BYTES,
) {
  /**
   * The mosaic of covers [hashes] at [side] pixels, for Wave's own screens; null when it can't be
   * drawn, and the screen shows the four covers.
   */
  fun forApp(hashes: List<String>, side: Int): File? {
    val target = target("$side $hashes")
    if (used(target)) return target
    val files = hashes.map { cover(it, side / 2) }
    return if (null in files) null else draw(files.filterNotNull(), side / 2, target)
  }

  /**
   * The mosaic of [tiles] for Android Auto, which waits for online covers. With a tile that can't
   * be read, such as an online one offline, the first that can stands in and nothing is kept, so
   * the mosaic is drawn once they all load.
   */
  fun forAuto(tiles: List<ArtworkTile>): File? {
    val target = target(tiles.toString())
    if (used(target)) return target
    val files = tiles.map { tile ->
      when (tile) {
        is ArtworkTile.Cached -> ArtworkUris.mosaicTile(artwork, tile.hash)
        is ArtworkTile.Online -> download(tile.addresses)
      }
    }
    val sides = files.map { file -> file?.let(::squareSide) }
    if (null in sides) return files.getOrNull(sides.indexOfFirst { it != null })
    return draw(files.filterNotNull(), sides.filterNotNull().max(), target)
  }

  private fun target(key: String) =
    File(mosaics, "${ArtworkStore.hash(key.toByteArray(Charsets.UTF_8))}$MOSAIC_FILE")

  /** Whether [target] is there, marking it as used now so it outlives the ones that aren't. */
  private fun used(target: File): Boolean = target.isFile.also { if (it) target.setLastModified(System.currentTimeMillis()) }

  /** The smallest file of cover [hash] sharp at [half] pixels. */
  private fun cover(hash: String, half: Int): File? =
    when {
      half <= THUMBNAIL_SIDE -> ArtworkUris.thumbnailFile(artwork, hash)
      half <= ArtworkDimensions.MEDIUM_SIZE -> ArtworkUris.mediumFile(artwork, hash)
      else -> ArtworkUris.coverFile(artwork, hash)
    }

  /** Draws [files] in reading order, each [half] pixels wide, one decoded at a time. */
  private fun draw(files: List<File>, half: Int, target: File): File? =
    try {
      val bitmap = Bitmap.createBitmap(half * 2, half * 2, Bitmap.Config.ARGB_8888)
      try {
        val canvas = Canvas(bitmap)
        val smooth = Paint(Paint.FILTER_BITMAP_FLAG)
        files.forEachIndexed { index, file ->
          val tile = decode(file, half) ?: throw IOException("Unreadable cover ${file.name}")
          val left = (index % 2) * half
          val top = (index / 2) * half
          canvas.drawBitmap(tile, centreSquare(tile), Rect(left, top, left + half, top + half), smooth)
          tile.recycle()
        }
        write(bitmap, target)
      } finally {
        bitmap.recycle()
      }
      ArtworkUris.trimCache(mosaics, target, maxBytes, MOSAIC_FILE)
      target
    } catch (e: Exception) {
      WaveLog.w("WaveArtwork", "Couldn't draw a mosaic", e)
      null
    } catch (e: OutOfMemoryError) {
      WaveLog.w("WaveArtwork", "No memory to draw a mosaic", e)
      null
    }

  private fun write(bitmap: Bitmap, target: File) {
    mosaics.mkdirs()
    ArtworkStore.writeAtomically(target) { temp ->
      val saved = temp.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, QUALITY, it) }
      if (!saved) throw IOException("Could not write ${target.path}")
    }
  }

  private fun bounds(file: File) =
    BitmapFactory.Options().apply {
      inJustDecodeBounds = true
      BitmapFactory.decodeFile(file.path, this)
    }

  /** The side of the largest square in [file]'s image; null when it isn't one. */
  private fun squareSide(file: File): Int? = bounds(file).run { minOf(outWidth, outHeight) }.takeIf { it > 0 }

  /** [file]'s image, halved while its centre square stays at least [half] pixels wide. */
  private fun decode(file: File, half: Int): Bitmap? {
    val side = squareSide(file) ?: return null
    var sample = 1
    while (side / (sample * 2) >= half) sample *= 2
    return BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample })
  }

  /** The largest centred square of [bitmap], so non-square covers aren't stretched. */
  private fun centreSquare(bitmap: Bitmap): Rect {
    val side = minOf(bitmap.width, bitmap.height)
    val left = (bitmap.width - side) / 2
    val top = (bitmap.height - side) / 2
    return Rect(left, top, left + side, top + side)
  }

  companion object {
    /** The ending of a mosaic's file. */
    const val MOSAIC_FILE = ".jpg"

    /** The side of a cover's thumbnail (`AndroidArtworkProcessor`). */
    private const val THUMBNAIL_SIDE = 300
    private const val QUALITY = 90

    /**
     * Over three thousand list mosaics, or about three hundred of a playlist page's size, Android
     * Auto's included: a large Library's stay drawn. It can be this much because it is `cacheDir`,
     * which Android clears when the phone runs short of space.
     */
    private const val MAX_BYTES = 96L * 1024 * 1024
  }
}
