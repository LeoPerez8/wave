package expo.modules.wavenative.scan

import java.io.File

/** The folders directly inside one, for Music folders' tree. */
object Subfolders {
  /** Their names, without the hidden ones a scan skips; null when [folder] can't be read. */
  fun of(folder: File): List<String>? =
    folder.listFiles { child -> !child.name.startsWith(".") && child.isDirectory }?.map { it.name }
}
