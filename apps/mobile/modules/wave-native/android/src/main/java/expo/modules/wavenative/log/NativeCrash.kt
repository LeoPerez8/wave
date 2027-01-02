package expo.modules.wavenative.log

import java.io.IOException
import java.io.InputStream

/**
 * What the app log says of a native crash (#3482), read from the tombstone Android keeps with its
 * record: a protobuf whose fields are numbered in AOSP's `system/core/debuggerd/proto/tombstone.proto`.
 * Only the signal, the abort message, the uptime and the crashing thread's name and frames are
 * decoded. Memory, registers, maps, open files, Android's log and the command line are skipped.
 */
object NativeCrash {
  /** The most of a tombstone read. Android writes its fields in order, the threads before the maps and its log. */
  const val MAX_BYTES = 4 * 1024 * 1024

  /** The largest thread decoded; one is a few KB. */
  private const val MAX_THREAD_BYTES = 1024 * 1024
  private const val MAX_FRAMES = 25
  private const val MAX_ABORT = 500
  private const val MAX_NAME = 160

  /** The most of a text field decoded, before what is private comes out of it and it's cut to length. */
  private const val MAX_TEXT_BYTES = 4096

  private class Frame(val pc: Long, val function: String, val offset: Long, val library: String, val buildId: String)

  private class CrashedThread(val name: String, val frames: List<Frame>, val more: Int)

  /** The crash in [tombstone], in lines for the log; null when it's missing, cut short or malformed. Never throws. */
  fun read(tombstone: InputStream, maxBytes: Int = MAX_BYTES): String? =
    runCatching { describe(Message(tombstone.buffered(), maxBytes)) }.getOrNull()

  private fun describe(message: Message): String? {
    var tid = 0L
    var signal: String? = null
    var abort = ""
    var uptime = 0L
    var thread: CrashedThread? = null
    try {
      while (message.next()) {
        when (message.field) {
          6 -> tid = message.number()
          10 -> signal = signal(message.nested(MAX_THREAD_BYTES))
          14 -> abort = message.text()
          // The thread's id (6) comes before the threads.
          16 -> message.nested(MAX_THREAD_BYTES)?.let { entry -> thread = crashed(entry, tid) ?: thread }
          20 -> uptime = message.number()
          else -> message.skip()
        }
      }
    } catch (_: CapReached) {
      // What came before the cap was read whole.
    }
    if (signal == null && thread == null) return null
    val where = listOfNotNull(
      signal ?: "Unknown signal",
      thread?.name?.ifEmpty { null }?.let { "in thread $it" },
      uptime.takeIf { it > 0 }?.let { "$it s after Wave started" },
    ).joinToString(", ")
    val lines = mutableListOf(where)
    withoutPrivate(abort).ifEmpty { null }?.let { lines += "Abort message: ${capped(it, MAX_ABORT)}" }
    thread?.takeIf { it.frames.isNotEmpty() }?.let { lines += frameLines(it) }
    return lines.joinToString("\n")
  }

  /** "Signal 6 (SIGABRT), code -1 (SI_QUEUE)". */
  private fun signal(message: Message?): String? {
    message ?: return null
    var number = 0
    var name = ""
    var code = 0
    var codeName = ""
    while (message.next()) {
      when (message.field) {
        1 -> number = message.number().toInt()
        2 -> name = message.name()
        3 -> code = message.number().toInt()
        4 -> codeName = message.name()
        else -> message.skip()
      }
    }
    fun named(value: Int, name: String) = if (name.isEmpty()) "$value" else "$value ($name)"
    return "Signal ${named(number, name)}, code ${named(code, codeName)}"
  }

  /** The thread in [entry], one of the tombstone's map from id to thread, when it's [tid]'s. */
  private fun crashed(entry: Message, tid: Long): CrashedThread? {
    var id = 0L
    var thread: CrashedThread? = null
    while (entry.next()) {
      when {
        entry.field == 1 -> id = entry.number()
        entry.field == 2 && id == tid -> thread = entry.nested(MAX_THREAD_BYTES)?.let { readThread(it) }
        else -> entry.skip()
      }
    }
    return thread
  }

  private fun readThread(message: Message): CrashedThread {
    var name = ""
    val frames = mutableListOf<Frame>()
    var more = 0
    while (message.next()) {
      when (message.field) {
        2 -> name = withoutPrivate(message.name())
        4 -> if (frames.size < MAX_FRAMES) {
          message.nested(MAX_THREAD_BYTES)?.let { frames += frame(it) }
        } else {
          more++
          message.skip()
        }
        else -> message.skip()
      }
    }
    return CrashedThread(name, frames, more)
  }

  private fun frame(message: Message): Frame {
    var pc = 0L
    var function = ""
    var offset = 0L
    var file = ""
    var buildId = ""
    while (message.next()) {
      when (message.field) {
        1 -> pc = message.number()
        4 -> function = message.name()
        5 -> offset = message.number()
        6 -> file = message.text()
        8 -> buildId = message.name()
        else -> message.skip()
      }
    }
    return Frame(pc, function, offset, library(file), buildId)
  }

  /** [path]'s file name: `libjsi.so` also for one inside the APK (`…/base.apk!libjsi.so`), and no address. */
  private fun library(path: String): String = when {
    path.startsWith("<anonymous") -> "<anonymous>"
    path.isEmpty() -> "<unknown>"
    else -> capped(path.substringAfterLast('/').substringAfterLast('!'), MAX_NAME)
  }

  /** The frames as Android's own crash text writes them, so its symbol tools can read them, and their libraries' build ids. */
  private fun frameLines(thread: CrashedThread): List<String> {
    val frames = thread.frames.mapIndexed { index, frame ->
      val function = if (frame.function.isEmpty()) "" else " (${frame.function}+${frame.offset})"
      "#${"$index".padStart(2, '0')} pc ${java.lang.Long.toHexString(frame.pc).padStart(16, '0')}  ${frame.library}$function"
    }
    val more = if (thread.more > 0) listOf("… ${thread.more} more") else emptyList()
    val ids = thread.frames.filter { it.buildId.isNotEmpty() }.map { "${it.library} ${it.buildId}" }.distinct()
    return listOf("Frames:") + frames + more + if (ids.isEmpty()) emptyList() else listOf("Build ids: ${ids.joinToString(", ")}")
  }

  private fun capped(text: String, length: Int) = if (text.length > length) "${text.take(length)}…" else text

  /** A file of the phone's storage, to the end of the line: a song's name has spaces and quotes. */
  private val STORAGE_PATH = Regex("""(?<!\w)(?:file://)?/(?:storage|sdcard|mnt|data)\b.*""", RegexOption.IGNORE_CASE)
  private val URL = Regex("""\b[a-z][\w+.-]*://\S+""", RegexOption.IGNORE_CASE)
  private val EMAIL = Regex("""[\w.+%-]+@[\w.-]+""")
  private val PATH = Regex("""(?<![\w;)/])(?:\.{1,2}|~)?/[^\s'"():,;]+""")
  private val SOURCE_FILE = Regex("""[\w.+-]+\.(?:c|cc|cpp|cxx|h|hpp|rs|kt|java)""")

  /**
   * [text] without secrets, URLs, email addresses and paths, as an abort message can hold anything.
   * A source file keeps its name, which says which check failed.
   */
  private fun withoutPrivate(text: String): String {
    var out = AppLogEntry.redactSecrets(text.trim())
    out = STORAGE_PATH.replace(out) { "[path]" }
    out = URL.replace(out) { "[url]" }
    out = EMAIL.replace(out) { "[email]" }
    return PATH.replace(out) { path ->
      val file = path.value.substringAfterLast('/')
      if (SOURCE_FILE.matches(file)) "[path]/$file" else "[path]"
    }
  }

  private class CapReached : IOException()

  /** Reads a protobuf message's fields in order from [input], [left] bytes of it at most. Throws on a broken one. */
  private class Message(private val input: InputStream, private var left: Int) {
    var field = 0
      private set
    private var wire = 0

    /** Moves to the next field, which [number], [text], [nested] or [skip] must then take; false at the end. */
    fun next(): Boolean {
      val first = byte()
      if (first < 0) return false
      val tag = varint(first)
      field = (tag ushr 3).toInt()
      wire = (tag and 7).toInt()
      if (field <= 0) malformed()
      return true
    }

    fun number(): Long = if (wire == VARINT) varint(byte()) else malformed()

    /** The field's text, its first [MAX_TEXT_BYTES] bytes. */
    fun text(): String {
      val length = length()
      val kept = minOf(length, MAX_TEXT_BYTES)
      val text = String(take(kept), Charsets.UTF_8)
      drop(length - kept)
      return text
    }

    /** The field's text on one line, cut to a name's length. */
    fun name(): String = capped(text().replace(Regex("\\s+"), " "), MAX_NAME)

    /** The message in the field; null, and skipped, when it's larger than [max]. */
    fun nested(max: Int): Message? {
      val length = length()
      if (length <= max) return Message(take(length).inputStream(), Int.MAX_VALUE)
      drop(length)
      return null
    }

    fun skip() {
      when (wire) {
        VARINT -> varint(byte())
        FIXED64 -> drop(8)
        LENGTH -> drop(length())
        FIXED32 -> drop(4)
        else -> malformed()
      }
    }

    private fun length(): Int {
      if (wire != LENGTH) malformed()
      val length = varint(byte())
      return if (length in 0..Int.MAX_VALUE) length.toInt() else malformed()
    }

    private fun varint(first: Int): Long {
      var next = first
      var value = 0L
      var shift = 0
      while (true) {
        if (next < 0 || shift > 63) malformed()
        value = value or ((next and 0x7f).toLong() shl shift)
        if (next and 0x80 == 0) return value
        shift += 7
        next = byte()
      }
    }

    private fun byte(): Int {
      if (left == 0) throw CapReached()
      left--
      return input.read()
    }

    private fun take(length: Int): ByteArray {
      spend(length)
      val bytes = ByteArray(length)
      var read = 0
      while (read < length) {
        val n = input.read(bytes, read, length - read)
        if (n < 0) malformed()
        read += n
      }
      return bytes
    }

    /** Reads past [length] bytes: a file's own skip doesn't say when it passes the end. */
    private fun drop(length: Int) {
      spend(length)
      val scratch = ByteArray(minOf(length, 8192))
      var dropped = 0
      while (dropped < length) {
        val n = input.read(scratch, 0, minOf(scratch.size, length - dropped))
        if (n < 0) malformed()
        dropped += n
      }
    }

    private fun spend(length: Int) {
      if (length > left) throw CapReached()
      left -= length
    }

    private fun malformed(): Nothing = throw IOException("Not a tombstone")

    private companion object {
      const val VARINT = 0
      const val FIXED64 = 1
      const val LENGTH = 2
      const val FIXED32 = 5
    }
  }
}
