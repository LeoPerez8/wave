package expo.modules.wavenative.artwork

import java.io.File
import java.io.IOException

/** Only files written by the two image stores. Never descend into playlist images. */
class ArtworkExpiry(private val directory: File) {
  private val name = Regex("([a-f0-9]{40})(?:_(?:thumb|medium)[.]jpg|[.](?:jpg|png|webp|gif|bmp|img|palette))")

  private fun groups(dir: File): Map<String, List<File>> {
    if (!dir.exists()) return emptyMap()
    val files = dir.listFiles() ?: throw IOException("Cannot list artwork")
    return files.filter { name.matches(it.name) && it.isFile }.groupBy { it.name.take(40) }
  }

  private fun newest(files: List<File>) = files.maxOf { it.lastModified().takeIf { time -> time > 0 } ?: Long.MAX_VALUE }

  fun old(before: Long) = groups(directory).mapValues { newest(it.value) }.filterValues { it <= before }

  fun prune(covers: List<String>, keptPhotos: List<String>, before: Long, photoBefore: Long): Long {
    val selected = covers.toSet()
    val kept = keptPhotos.map { File(it).name.take(40) }.toSet()
    var bytes = 0L
    fun removeOld(files: List<File>, cutoff: Long) {
      if (newest(files) > cutoff) return
      for (file in files) {
        val size = file.length()
        if (file.delete()) bytes += size
      }
    }
    for ((hash, files) in groups(directory)) {
      if (hash in selected) synchronized(ArtworkStore.lockFor(hash)) { removeOld(files, before) }
    }
    for ((hash, files) in groups(File(directory, "artists"))) {
      if (hash !in kept) removeOld(files, photoBefore)
    }
    return bytes
  }
}
