package expo.modules.wavenative.normalize

import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption

/**
 * Keeps a song whose decoding makes Android abort Wave from doing it on every charge (#3491). No code
 * can catch that abort, so a mark in [dir] names the song while it's measured ([around]). When the
 * mark of an earlier process is still there and [nativeCrash] knows that process ended in one,
 * background measuring waits [HOLD_MS] ([leftMs]) and then takes that song last, or not at all after
 * a second crash, until the file or Wave ([version]) changes. The Library store hears nothing of it:
 * the fault may be the phone's. A process that ended any other way leaves its mark for nothing.
 *
 * [nativeCrash]: when process `pid` ended in a native crash, at or after `since`; null when it didn't.
 */
class CrashGuard(
  private val dir: File,
  private val version: Long,
  private val pid: Int,
  private val now: () -> Long,
  private val nativeCrash: (pid: Int, since: Long) -> Long?,
) {
  /** A file as it was when Wave crashed on it. */
  private data class Song(val path: String, val sizeBytes: Long, val modifiedAt: Long)

  private var settled = false
  private var crashedAt: Long? = null
  private val songs = HashMap<Song, Int>()
  private val markFile get() = File(dir, MARK_FILE)
  private val crashesFile get() = File(dir, CRASHES_FILE)

  /** Runs [read], which decodes [path], under the mark. On the meter thread: it writes a small file, unsynced, as a crash of Wave alone can't lose it. */
  fun <T> around(path: String, read: () -> T): T {
    settle()
    runCatching {
      dir.mkdirs()
      DataOutputStream(markFile.outputStream().buffered()).use {
        it.writeInt(pid)
        it.writeLong(now())
        it.write(song(path))
      }
    }
    return try {
      read()
    } finally {
      markFile.delete()
    }
  }

  /** How long background measuring still waits; 0 when it doesn't. */
  @Synchronized
  fun leftMs(): Long {
    settle()
    val at = crashedAt ?: return 0
    val since = now() - at
    return if (since in 0 until HOLD_MS) HOLD_MS - since else 0
  }

  /** How many times Wave crashed measuring the file at [path] as it is now. */
  fun crashes(path: String): Int = if (!any()) 0 else File(path).let { crashes(path, it.length(), it.lastModified()) }

  @Synchronized
  fun crashes(path: String, sizeBytes: Long, modifiedAt: Long): Int {
    settle()
    return songs[Song(path, sizeBytes, modifiedAt)] ?: 0
  }

  /** Whether the queue shouldn't measure [path] now: Wave crashed on it within the day, or twice. */
  fun leavesOut(path: String): Boolean = when (crashes(path)) {
    0 -> false
    1 -> leftMs() > 0
    else -> true
  }

  /** Whether Wave crashed on any file it may still meet. */
  @Synchronized
  fun any(): Boolean {
    settle()
    return songs.isNotEmpty()
  }

  /** Once per process, before its first mark: what the last one left. */
  @Synchronized
  private fun settle() {
    if (settled) return
    settled = true
    runCatching { readCrashes() }
    if (!markFile.isFile) return
    runCatching {
      DataInputStream(markFile.inputStream().buffered()).use {
        val at = nativeCrash(it.readInt(), it.readLong()) ?: return@use
        val song = it.song()
        crashedAt = at
        songs[song] = (songs[song] ?: 0) + 1
        writeCrashes()
      }
    }
    markFile.delete()
  }

  private fun readCrashes() {
    if (!crashesFile.isFile) return
    DataInputStream(crashesFile.inputStream().buffered()).use {
      val same = it.readLong() == version
      crashedAt = it.readLong()
      if (same) repeat(it.readInt()) { _ -> songs[it.song()] = it.readInt() }
    }
  }

  private fun writeCrashes() {
    val next = File(dir, "$CRASHES_FILE.next")
    DataOutputStream(next.outputStream().buffered()).use {
      it.writeLong(version)
      it.writeLong(crashedAt ?: 0)
      it.writeInt(songs.size)
      for ((song, count) in songs) {
        it.write(song)
        it.writeInt(count)
      }
    }
    Files.move(next.toPath(), crashesFile.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
  }

  private fun song(path: String) = File(path).let { Song(path, it.length(), it.lastModified()) }

  private fun DataOutputStream.write(song: Song) {
    writeUTF(song.path)
    writeLong(song.sizeBytes)
    writeLong(song.modifiedAt)
  }

  private fun DataInputStream.song() = Song(readUTF(), readLong(), readLong())

  companion object {
    const val MARK_FILE = "measuring"
    const val CRASHES_FILE = "crashed-measuring"
    const val HOLD_MS = 24 * 60 * 60_000L
  }
}
