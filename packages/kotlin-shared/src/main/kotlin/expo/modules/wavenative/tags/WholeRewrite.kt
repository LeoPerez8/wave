package expo.modules.wavenative.tags

import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import org.jaudiotagger.audio.AudioFile
import org.jaudiotagger.audio.AudioFileIO
import org.jaudiotagger.audio.ogg.OggVorbisTagWriter

/** The song's storage has no room for the copy its tags are written into. */
class NoRoomToTagException(file: File) : IOException("No room beside ${file.name} for a copy to tag")

/**
 * Changes a file by writing the new one whole beside it and renaming it over the old one (#2928),
 * so a process killed at any moment leaves the old file or the new one, never a mix. jaudiotagger
 * alone doesn't: it shifts an MP3's, FLAC's, M4A's or WAV's audio inside the file, and copies a
 * finished Ogg over the old one's bytes.
 *
 * A kill leaves the copy behind. No scan takes it for a song (its extension isn't audio), and the
 * next write to the same song replaces it.
 */
internal object WholeRewrite {
  /** Left free after the copy: the new tags (a cover, mostly) make it larger than the song. */
  private const val SPARE_BYTES = 32L * 1024 * 1024
  private const val SUFFIX = ".tagging"
  /** The longest name Android's and Linux's file systems take. */
  private const val MAX_NAME_BYTES = 255

  /** Replaces [file] with what [write] writes over the copy it is given (absent, or a killed write's). */
  fun <A> replace(file: File, write: (File) -> A): A {
    val copy = copyOf(file)
    try {
      val written = write(copy)
      // On disk before it takes the song's name: a phone that dies then has it whole too.
      RandomAccessFile(copy, "rw").use { it.fd.sync() }
      // ATOMIC_MOVE is a plain rename. REPLACE_EXISTING deletes the target first, on Android too.
      // Android's shared storage and Windows set their own.
      runCatching { Files.setPosixFilePermissions(copy.toPath(), Files.getPosixFilePermissions(file.toPath())) }
      Files.move(copy.toPath(), file.toPath(), StandardCopyOption.ATOMIC_MOVE)
      return written
    } finally {
      copy.delete()
    }
  }

  /**
   * Writes [audio]'s tags, read from [file], with jaudiotagger. With [wholeOnly] it is this way or
   * not at all ([NoRoomToTagException]); otherwise a song with no [room] for the copy, or that
   * can't be replaced (open in another program on Windows), is written in place, as it always was.
   */
  fun writeTag(audio: AudioFile, file: File, wholeOnly: Boolean, room: (File) -> Long) {
    // Read-only: jaudiotagger refuses it, while a rename would go over it.
    if (!file.canWrite()) return AudioFileIO.write(audio)
    if (room(file) < file.length() + SPARE_BYTES) {
      if (wholeOnly) throw NoRoomToTagException(file)
      return AudioFileIO.write(audio)
    }
    try {
      replace(file) { copy -> tagCopy(audio, file, copy) }
    } catch (e: java.nio.file.FileSystemException) {
      if (wholeOnly) throw e
      AudioFileIO.write(audio)
    }
  }

  private fun tagCopy(audio: AudioFile, file: File, copy: File) {
    if (audio.ext.lowercase() in OGG) {
      // jaudiotagger's own writer would go through a second copy, and a kill would leave that one for good.
      RandomAccessFile(file, "r").use { from ->
        RandomAccessFile(copy, "rw").use { to ->
          to.setLength(0)
          OggVorbisTagWriter().write(audio.tag, from, to)
        }
      }
      return
    }
    Files.copy(file.toPath(), copy.toPath(), StandardCopyOption.REPLACE_EXISTING)
    audio.file = copy
    try {
      AudioFileIO.write(audio)
    } finally {
      audio.file = file
    }
  }

  private fun copyOf(file: File): File {
    val name = file.name + SUFFIX
    val fits = name.toByteArray(Charsets.UTF_8).size <= MAX_NAME_BYTES
    return File(file.absoluteFile.parentFile, if (fits) name else "${Integer.toHexString(file.name.hashCode())}$SUFFIX")
  }

  private val OGG = setOf("ogg", "oga")
}
