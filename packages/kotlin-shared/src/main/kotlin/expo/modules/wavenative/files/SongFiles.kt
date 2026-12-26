package expo.modules.wavenative.files

import java.io.File
import java.nio.file.Files
import java.nio.file.attribute.BasicFileAttributes
import java.nio.file.attribute.FileTime

/**
 * A song's file as it was at one moment: once another file takes its name, or something writes into
 * it, [of] gives one that isn't equal. [key] is the file system's own name for it (null on Windows).
 */
data class FileState(val bytes: Long, val changed: FileTime, val key: Any?) {
  companion object {
    /** Throws `NoSuchFileException` when [file] is gone. */
    fun of(file: File): FileState {
      val read = Files.readAttributes(file.toPath(), BasicFileAttributes::class.java)
      return FileState(read.size(), read.lastModifiedTime(), read.fileKey())
    }
  }
}

/**
 * One change of what a song's name holds at a time: a tag write looks at the file and takes its
 * place, and a quality replacement is published over it, each as one step to the other.
 */
object SongFiles {
  fun <A> changing(change: () -> A): A = synchronized(this, change)
}
