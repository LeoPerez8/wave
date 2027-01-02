package expo.modules.wavenative.normalize

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.EOFException
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.RandomAccessFile
import java.nio.file.Files
import java.nio.file.StandardCopyOption

/** A Library file to measure, as the Library store last saw it (JS's `SongToMeasure`). */
data class LibrarySong(val id: Long, val path: String, val sizeBytes: Long, val modifiedAt: Long, val tasks: Int = LOUDNESS) {
  companion object {
    const val LOUDNESS = 1
    const val HEAD = 2
    const val TAIL = 4
    const val EDGES = HEAD or TAIL
    const val ALL = LOUDNESS or EDGES
  }
}

/**
 * What measuring [song] gave the charging job, kept until the app takes it in (JS's
 * `LibraryMeasurement`). [seq] is its place among the results, which only grows; [loudness] (LUFS)
 * and [peak] (0–1) mean something for [Kind.MEASURED] only.
 */
data class LibraryResult(val seq: Long, val song: LibrarySong, val kind: Kind, val loudness: Double, val peak: Double,
  val head: String? = null, val tail: String? = null, val method: Int = BeatEdge.methodFor(song.path),
) {
  /** Its edges are as this build measures them; ones of an older method are measured again. */
  val current get() = method == BeatEdge.methodFor(song.path)

  enum class Kind {
    MEASURED,
    UNMEASURABLE,

    /** The file couldn't be opened: it waits for the app's next list, which still has it if it's there. */
    UNREADABLE,
    EDGES,
  }
}

/**
 * The charging job's work and what it did, in [dir] (Normalize Volume, [LibraryMeasurements]): the
 * Library files the app handed over to measure ([replace]), and a journal of the results, one
 * appended as each file is done, so a run stopped mid-file (unplugged, out of time, the process
 * killed) loses only that file. The Library store stays the schema's only owner: the app takes
 * the results in ([results]) and then has them forgotten ([forget]), which drops their songs from
 * the list too. A song with a result isn't measured again while the result is kept, so a list the
 * app handed over before taking results in doesn't redo them. Thread-safe: JS and the job's
 * thread share it.
 */
class LibraryToMeasure(private val dir: File, private val guard: CrashGuard? = null) {
  private var loaded = false
  private var songs: List<LibrarySong> = emptyList()
  private val results = ArrayList<LibraryResult>()
  private val done = HashMap<LibrarySong, Int>()
  private var cursor = 0
  private var selected = 0

  private fun mark(result: LibraryResult) {
    val key = result.song.copy(tasks = 0)
    val tasks = if (result.current) result.song.tasks else result.song.tasks and LibrarySong.LOUDNESS
    done[key] = (done[key] ?: 0) or tasks
  }

  private fun pending(song: LibrarySong, enabled: Int): Int =
    song.tasks and enabled and (done[song.copy(tasks = 0)] ?: 0).inv()
  private var nextSeq = 1L

  private val listFile get() = File(dir, LIST_FILE)
  private val resultsFile get() = File(dir, RESULTS_FILE)

  /** The app's list of files to measure, in its order, in place of the one before. */
  @Synchronized
  fun replace(songs: List<LibrarySong>) {
    load()
    cursor = 0
    this.songs = songs.toList()
    writeList()
  }

  private fun crashes(song: LibrarySong) = guard?.crashes(song.path, song.sizeBytes, song.modifiedAt) ?: 0

  /**
   * The first file of the list without a result: the one to measure next. Null: nothing left. One Wave
   * crashed on once comes after all the others, and one it crashed on twice not at all ([CrashGuard]).
   */
  @Synchronized
  fun next(enabled: Int = LibrarySong.ALL): LibrarySong? {
    load()
    if (selected != enabled) {
      cursor = 0
      selected = enabled
    }
    while (cursor < songs.size) {
      val song = songs[cursor]
      val tasks = pending(song, enabled)
      if (tasks != 0 && crashes(song) == 0) return song.copy(tasks = tasks)
      cursor++
    }
    if (guard?.any() != true) return null
    return songs.firstOrNull { pending(it, enabled) != 0 && crashes(it) == 1 }?.let { it.copy(tasks = pending(it, enabled)) }
  }

  /** How many files of the list have no result and are still to be tried. */
  @Synchronized
  fun left(enabled: Int = LibrarySong.ALL): Int {
    load()
    return songs.count { pending(it, enabled) != 0 && crashes(it) < 2 }
  }

  /** The player saved an edge after the list was handed over. Journal just the
   * completed task, so a cold charging run skips it without rewriting the list. */
  @Synchronized
  fun playerKept(edge: LibrarySong) {
    load()
    // selectLibraryToMeasure hands files over by ascending Track id.
    val index = songs.binarySearchBy(edge.id) { it.id }
    if (index < 0) return
    val song = songs[index]
    if (edge != song.copy(tasks = edge.tasks) || pending(song, edge.tasks and LibrarySong.EDGES) == 0) return
    record(edge, LibraryResult.Kind.EDGES, 0.0, 0.0)
  }

  /** Keeps what measuring [song] gave, on disk before it returns. */
  @Synchronized
  fun record(song: LibrarySong, kind: LibraryResult.Kind, loudness: Double, peak: Double, head: String? = null, tail: String? = null): LibraryResult {
    load()
    val result = LibraryResult(nextSeq++, song, kind, loudness, peak, head, tail)
    dir.mkdirs()
    FileOutputStream(resultsFile, true).use { out ->
      out.write(bytesOf(result))
      out.fd.sync()
    }
    results += result
    mark(result)
    return result
  }

  /** The first [limit] results kept, in their order. */
  @Synchronized
  fun results(limit: Int): List<LibraryResult> {
    load()
    return results.take(limit.coerceAtLeast(0))
  }

  /** The app kept the results through [seq] in the Library store: they go, and their songs leave the list. */
  @Synchronized
  fun forget(seq: Long) {
    load()
    val taken = results.filter { it.seq <= seq }
    if (taken.isEmpty()) return
    results.removeAll { it.seq <= seq }
    done.clear()
    taken.forEach(::mark)
    songs = songs.mapNotNull { song ->
      val tasks = pending(song, LibrarySong.ALL)
      if (tasks == 0) null else song.copy(tasks = tasks)
    }
    cursor = 0
    done.clear()
    results.forEach(::mark)
    writeList()
    writeResults()
  }

  private fun load() {
    if (loaded) return
    loaded = true
    readList()
    readResults()
  }

  private fun readList() {
    val file = listFile
    if (!file.isFile) return
    try {
      DataInputStream(file.inputStream().buffered()).use { input ->
        val version = input.readInt()
        if (version !in 1..VERSION) return
        val current = version == 1 || input.readInt() == BeatEdge.METHOD
        nextSeq = maxOf(nextSeq, input.readLong())
        val count = input.readInt()
        songs = List(count) { LibrarySong(id = input.readLong(), sizeBytes = input.readLong(), modifiedAt = input.readLong(),
          path = input.readUTF(), tasks = if (version == 1) LibrarySong.LOUDNESS else input.readUnsignedByte() and
            (if (current) LibrarySong.ALL else LibrarySong.LOUDNESS)) }
      }
    } catch (_: IOException) {
      // A list that can't be read is no list: the app hands over a new one at its next start.
      songs = emptyList()
    }
  }

  private fun readResults() {
    val file = resultsFile
    if (!file.isFile) return
    val bytes = try {
      file.readBytes()
    } catch (_: IOException) {
      return
    }
    val input = DataInputStream(ByteArrayInputStream(bytes))
    var whole = 0
    try {
      while (input.available() > 0) {
        // Earlier app versions wrote a positive sequence and only loudness.
        val seq = input.readLong()
        val extended = seq < 0
        val result = LibraryResult(
          seq = if (extended) -seq else seq,
          song = LibrarySong(id = input.readLong(), sizeBytes = input.readLong(), modifiedAt = input.readLong(), path = input.readUTF(),
            tasks = if (extended) input.readUnsignedByte() else LibrarySong.LOUDNESS),
          kind = LibraryResult.Kind.entries.getOrNull(input.readByte().toInt()) ?: throw EOFException(),
          loudness = input.readDouble(),
          peak = input.readDouble(),
          head = if (extended) input.readUTF().ifEmpty { null } else null,
          tail = if (extended) input.readUTF().ifEmpty { null } else null,
          method = if (extended) input.readInt() else 0,
        )
        results += result
        mark(result)
        nextSeq = maxOf(nextSeq, result.seq + 1)
        whole = bytes.size - input.available()
      }
    } catch (_: IOException) {
      // The last result was cut off mid-write (the process died): it's measured again.
    }
    if (whole < bytes.size) runCatching { RandomAccessFile(file, "rw").use { it.setLength(whole.toLong()) } }
  }

  private fun writeList() {
    replaceFile(listFile) { out ->
      out.writeInt(VERSION)
      out.writeInt(BeatEdge.METHOD)
      out.writeLong(nextSeq)
      out.writeInt(songs.size)
      for (song in songs) {
        out.writeLong(song.id)
        out.writeLong(song.sizeBytes)
        out.writeLong(song.modifiedAt)
        out.writeUTF(song.path)
        out.writeByte(song.tasks)
      }
    }
  }

  private fun writeResults() {
    replaceFile(resultsFile) { out -> for (result in results) out.write(bytesOf(result)) }
  }

  /** Writes [file] whole beside it and moves it in, so a reader finds the old one or the new one. */
  private fun replaceFile(file: File, write: (DataOutputStream) -> Unit) {
    dir.mkdirs()
    val next = File(dir, "${file.name}.next")
    FileOutputStream(next).use { stream ->
      val out = DataOutputStream(stream.buffered())
      write(out)
      out.flush()
      stream.fd.sync()
    }
    Files.move(next.toPath(), file.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
  }

  companion object {
    private const val VERSION = 2
    const val LIST_FILE = "to-measure"
    const val RESULTS_FILE = "measured"

    internal fun bytesOf(result: LibraryResult): ByteArray {
      val bytes = ByteArrayOutputStream()
      DataOutputStream(bytes).apply {
        writeLong(-result.seq)
        writeLong(result.song.id)
        writeLong(result.song.sizeBytes)
        writeLong(result.song.modifiedAt)
        writeUTF(result.song.path)
        writeByte(result.song.tasks)
        writeByte(result.kind.ordinal)
        writeDouble(result.loudness)
        writeDouble(result.peak)
        writeUTF(result.head.orEmpty())
        writeUTF(result.tail.orEmpty())
        writeInt(result.method)
        flush()
      }
      return bytes.toByteArray()
    }
  }
}
