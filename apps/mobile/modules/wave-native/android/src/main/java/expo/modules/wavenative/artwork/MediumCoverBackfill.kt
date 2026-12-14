package expo.modules.wavenative.artwork

import java.io.File
import java.nio.file.DirectoryStream
import java.nio.file.Files
import java.nio.file.Path

/** Inspect a bounded batch of names and encode at most one original per free turn. */
class MediumCoverBackfill(
  private val directory: File,
  private val encode: (original: File, medium: File) -> Boolean,
) : AutoCloseable {
  private val marker get() = File(directory, ".medium-v1-complete")
  private var stream: DirectoryStream<Path>? = null
  private var entries: Iterator<Path>? = null
  private var failed = false
  private var finished = false

  @Synchronized
  override fun close() {
    entries = null
    val open = stream
    stream = null
    open?.close()
  }

  /** True when this launch's pass is done. A failed cover is retried on the next launch. */
  @Synchronized
  fun step(): Boolean {
    if (finished) return true
    try {
      if (entries == null) {
        if (marker.isFile) {
          finished = true
          return true
        }
        directory.mkdirs()
        val open = Files.newDirectoryStream(directory.toPath())
        stream = open
        entries = open.iterator()
      }
      val files = checkNotNull(entries)
      repeat(64) {
        if (!files.hasNext()) {
          close()
          if (!failed) ArtworkStore.writeAtomically(marker, byteArrayOf(1))
          finished = true
          return true
        }
        val path = files.next()
        val name = path.fileName.toString()
        if (name.endsWith("_thumb.jpg")) return@repeat
        val hash = ArtworkUris.hashOf(name) ?: return@repeat
        val original = path.toFile()
        if (!original.isFile) return@repeat
        val medium = File(directory, "${hash}_medium.jpg")
        if (!medium.isFile) {
          val written = runCatching { encode(original, medium) && medium.isFile }.getOrDefault(false)
          if (!written) failed = true
        }
        return false
      }
      return false
    } catch (error: Exception) {
      close()
      throw error
    }
  }
}
