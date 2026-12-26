package expo.modules.wavenative.tags

import expo.modules.wavenative.files.FileState
import expo.modules.wavenative.files.SongFiles
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import org.jaudiotagger.audio.AudioFile
import org.jaudiotagger.audio.AudioFileIO
import org.jaudiotagger.audio.mp3.MP3File
import org.jaudiotagger.audio.ogg.OggVorbisTagWriter

/** The song's storage has no room for the copy its tags are written into. */
class NoRoomToTagException(file: File) : IOException("No room beside ${file.name} for a copy to tag")

/** The song isn't the file its tags were read from any more: replaced, written by another app, or gone. */
class SongChangedException(file: File) : IOException("${file.name} changed while its tags were written")

/** The storage a song is on, as a tag write needs it; a test stands in for a full one, or one that refuses. */
class SongStorage(
  /** The free space where a file is. */
  val room: (File) -> Long = File::getUsableSpace,
  /** Puts the first file in the second's place, whole. */
  val rename: (File, File) -> Unit = { from, to ->
    // ATOMIC_MOVE is a plain rename. REPLACE_EXISTING deletes the target first, on Android too.
    Files.move(from.toPath(), to.toPath(), StandardCopyOption.ATOMIC_MOVE)
  },
)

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

  /**
   * Replaces [file] with what [write] writes over the copy it is given (absent, or a killed write's).
   * With [asRead], only while the file is still that one ([SongChangedException]): a quality
   * replacement published meanwhile isn't undone, nor a deleted song brought back.
   */
  fun <A> replace(file: File, asRead: FileState? = null, storage: SongStorage = SongStorage(), write: (File) -> A): A {
    val copy = copyOf(file)
    try {
      val written = write(copy)
      // On disk before it takes the song's name: a phone that dies then has it whole too.
      RandomAccessFile(copy, "rw").use { it.fd.sync() }
      // Android's shared storage and Windows set their own.
      runCatching { Files.setPosixFilePermissions(copy.toPath(), Files.getPosixFilePermissions(file.toPath())) }
      SongFiles.changing {
        checkUnchanged(file, asRead)
        storage.rename(copy, file)
      }
      return written
    } finally {
      copy.delete()
    }
  }

  private fun checkUnchanged(file: File, asRead: FileState?) {
    if (asRead != null && runCatching { FileState.of(file) }.getOrNull() != asRead) throw SongChangedException(file)
  }

  /** Whether there is room beside [file] for a copy with larger tags. */
  fun hasRoom(file: File, storage: SongStorage): Boolean = storage.room(file) >= file.length() + SPARE_BYTES

  /**
   * Writes [audio]'s tags, read from [file] when it was [asRead], with jaudiotagger. With [wholeOnly]
   * it is this way or not at all ([NoRoomToTagException]); otherwise a song with no room for the
   * copy, or that can't be replaced (open in another program on Windows), is written in place.
   */
  fun writeTag(audio: AudioFile, file: File, asRead: FileState?, wholeOnly: Boolean, storage: SongStorage) {
    // Read-only: jaudiotagger refuses it, while a rename would go over it.
    if (!file.canWrite()) return AudioFileIO.write(audio)
    if (!hasRoom(file, storage)) {
      if (wholeOnly) throw NoRoomToTagException(file)
      return writeInPlace(audio, file, asRead)
    }
    try {
      replace(file, asRead, storage) { copy -> tagCopy(audio, file, copy) }
    } catch (e: java.nio.file.FileSystemException) {
      if (wholeOnly) throw e
      writeInPlace(audio, file, asRead)
    }
  }

  /**
   * Writes [audio]'s tags into [file] itself, read again: tagging a copy moves the place [audio]
   * remembers an MP3's audio at to the copy's, and a write from there goes over the first frames.
   */
  private fun writeInPlace(audio: AudioFile, file: File, asRead: FileState?) = SongFiles.changing {
    checkUnchanged(file, asRead)
    val original = AudioFileIO.read(file)
    if (audio is MP3File && original is MP3File) {
      original.iD3v1Tag = audio.iD3v1Tag
      original.setID3v2Tag(audio.iD3v2Tag)
    } else {
      original.tag = audio.tag
    }
    AudioFileIO.write(original)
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
