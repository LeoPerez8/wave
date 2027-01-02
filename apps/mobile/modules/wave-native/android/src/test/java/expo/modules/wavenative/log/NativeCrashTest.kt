package expo.modules.wavenative.log

import java.io.ByteArrayOutputStream
import java.io.InputStream
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** A protobuf message, encoded field by field as Android writes its tombstones. */
internal class Proto {
  private val out = ByteArrayOutputStream()

  val bytes: ByteArray get() = out.toByteArray()

  private fun varint(value: Long) {
    var left = value
    while (left and 0x7fL.inv() != 0L) {
      out.write(((left and 0x7f) or 0x80).toInt())
      left = left ushr 7
    }
    out.write(left.toInt())
  }

  private fun tag(field: Int, wire: Int) = varint((field.toLong() shl 3) or wire.toLong())

  fun number(field: Int, value: Long) = apply { tag(field, 0); varint(value) }

  fun bytes(field: Int, value: ByteArray) = apply { tag(field, 2); varint(value.size.toLong()); out.write(value) }

  fun text(field: Int, value: String) = bytes(field, value.toByteArray())

  fun message(field: Int, fill: Proto.() -> Unit) = bytes(field, Proto().apply(fill).bytes)

  fun fixed64(field: Int) = apply { tag(field, 1); out.write(ByteArray(8)) }

  fun fixed32(field: Int) = apply { tag(field, 5); out.write(ByteArray(4)) }

  /** A field of [length] bytes whose bytes never come. */
  fun lengthOnly(field: Int, length: Long) = apply { tag(field, 2); varint(length) }
}

internal fun Proto.frame(pc: Long, function: String?, offset: Long, file: String, buildId: String?) = message(4) {
  number(1, pc)
  number(2, 0x7a00000000 + pc)
  number(3, 0x7ff0000000)
  function?.let { text(4, it) }
  number(5, offset)
  text(6, file)
  buildId?.let { text(8, it) }
}

internal fun Proto.thread(id: Long, name: String, fill: Proto.() -> Unit) = message(16) {
  number(1, id)
  message(2) {
    number(1, id)
    text(2, name)
    message(3) { text(1, "x0"); number(2, 0x5ec3e7) }
    fill()
    message(5) { text(1, "x0"); text(2, "PRIVATE-MEMORY"); bytes(4, ByteArray(256)) }
  }
}

/** A tombstone of thread 4250 aborting, with [abort] as its message and [frames] as its backtrace. */
internal fun tombstone(abort: String? = "boom", frames: Proto.() -> Unit = {}) = Proto().apply {
  number(1, 1)
  text(2, "maker/phone/PRIVATE-FINGERPRINT")
  number(5, 4242)
  number(6, 4250)
  text(9, "PRIVATE-COMMAND")
  message(10) {
    number(1, 6)
    text(2, "SIGABRT")
    number(3, -1)
    text(4, "SI_QUEUE")
    message(10) { text(2, "PRIVATE-MEMORY") }
  }
  abort?.let { text(14, it) }
  thread(4242, "main") { frame(0x10, "other", 1, "/system/lib64/libother.so", "0123") }
  thread(4250, "mqt_v_native", frames)
  message(17) { text(7, "/PRIVATE-MAP") }
  message(18) { text(1, "main"); message(2) { text(6, "PRIVATE-LOGCAT") } }
  message(19) { text(2, "/PRIVATE-FD") }
  number(20, 4)
}

class NativeCrashTest {
  private val app = "/data/app/~~aB3==/dev.leoperez.wave-Xy9==/"

  private fun read(proto: Proto, maxBytes: Int = NativeCrash.MAX_BYTES) = NativeCrash.read(proto.bytes.inputStream(), maxBytes)

  private fun abortLine(message: String): String? =
    read(tombstone(message))?.lines()?.single { it.startsWith("Abort message: ") }?.removePrefix("Abort message: ")

  @Test
  fun saysTheSignalTheThreadTheAbortMessageAndTheFrames() {
    val crash = read(
      tombstone("terminating due to uncaught exception") {
        frame(0x5f3a0, "abort", 164, "/apex/com.android.runtime/lib64/bionic/libc.so", "aa11")
        frame(0x1234, "facebook::jsi::Value::~Value()", 0, "${app}lib/arm64/libjsi.so", "bb22")
        frame(0x99, null, 0, "${app}base.apk!libwave.so", "cc33")
        frame(0x5f400, "raise", 8, "/apex/com.android.runtime/lib64/bionic/libc.so", "aa11")
        frame(0x40, null, 0, "<anonymous:7a12345000>", null)
      },
    )

    assertEquals(
      """
      Signal 6 (SIGABRT), code -1 (SI_QUEUE), in thread mqt_v_native, 4 s after Wave started
      Abort message: terminating due to uncaught exception
      Frames:
      #00 pc 000000000005f3a0  libc.so (abort+164)
      #01 pc 0000000000001234  libjsi.so (facebook::jsi::Value::~Value()+0)
      #02 pc 0000000000000099  libwave.so
      #03 pc 000000000005f400  libc.so (raise+8)
      #04 pc 0000000000000040  <anonymous>
      Build ids: libc.so aa11, libjsi.so bb22, libwave.so cc33
      """.trimIndent(),
      crash,
    )
  }

  @Test
  fun leavesOutMemoryRegistersMapsFilesLogsAndTheCommandLine() {
    val crash = read(tombstone { frame(1, "f", 0, "${app}lib/arm64/liba.so", "aa") })!!

    assertFalse(crash, crash.contains("PRIVATE"))
    assertFalse(crash, crash.contains("5ec3e7"))
    assertFalse(crash, crash.contains("/"))
    assertFalse(crash, crash.contains("libother"))
  }

  @Test
  fun skipsFieldsItDoesNotKnow() {
    val known = tombstone { frame(1, "f", 2, "liba.so", "aa") }
    val unknown = Proto().number(900, Long.MAX_VALUE).fixed64(901).fixed32(902).text(903, "new")
    val crash = NativeCrash.read((unknown.bytes + known.bytes + unknown.bytes).inputStream())

    assertEquals(read(known), crash)
  }

  @Test
  fun keepsTwentyFiveFramesAndCountsTheRest() {
    val crash = read(tombstone { repeat(40) { frame(it.toLong(), "f$it", 0, "lib$it.so", "%02x".format(it)) } })!!

    assertEquals(25, crash.lines().count { it.startsWith("#") })
    assertTrue(crash, crash.contains("\n… 15 more\n"))
    assertTrue(crash, crash.contains("lib24.so 18"))
    assertFalse(crash, crash.contains("lib25.so"))
  }

  @Test
  fun aTombstoneCutShortAnywhereSaysNothing() {
    val whole = Proto().apply {
      number(6, 7)
      message(10) { number(1, 11) }
      thread(7, "main") { frame(1, "f", 0, "liba.so", "aa") }
    }.bytes
    // A cut between two fields can't be told from an end; every other one is a broken field.
    val ends = setOf(2, 2 + 4)
    for (length in 0 until whole.size) {
      if (length in ends) continue
      assertNull("cut at $length", NativeCrash.read(whole.copyOf(length).inputStream()))
    }
    assertTrue(NativeCrash.read(whole.inputStream())!!.contains("liba.so"))
  }

  @Test
  fun malformedBytesSayNothingAndNeverThrow() {
    assertNull(NativeCrash.read(ByteArray(0).inputStream()))
    assertNull(NativeCrash.read(ByteArray(64) { -1 }.inputStream()))
    assertNull(NativeCrash.read("Not a tombstone, but text".byteInputStream()))
    assertNull(read(Proto().text(6, "a thread id that isn't a number")))
    assertNull(read(tombstone().lengthOnly(17, -1)))
    assertNull(
      NativeCrash.read(object : InputStream() {
        override fun read(): Int = throw java.io.IOException("gone")
      }),
    )
  }

  @Test
  fun readsNoFurtherThanItsCapAndKeepsWhatCameBefore() {
    val small = tombstone { frame(1, "f", 0, "liba.so", "aa") }.bytes
    var served = 0
    val endless = object : InputStream() {
      override fun read(): Int = (if (served < small.size) small[served].toInt() and 0xff else 0x08).also { served++ }
    }

    val crash = NativeCrash.read(endless, small.size + 1_000)!!

    assertTrue(crash, crash.contains("liba.so"))
    assertTrue("read $served", served <= small.size + 1_000 + 8_192)
  }

  @Test
  fun aFieldPastTheCapIsNotRead() {
    val crash = read(tombstone { frame(1, "f", 0, "liba.so", "aa") }.lengthOnly(18, 1_000_000_000))!!

    assertTrue(crash, crash.contains("liba.so"))
  }

  @Test
  fun anOversizedThreadIsSkippedAndTheSignalStays() {
    val crash = read(tombstone { bytes(5, ByteArray(2 * 1024 * 1024)) })

    assertEquals("Signal 6 (SIGABRT), code -1 (SI_QUEUE), 4 s after Wave started\nAbort message: boom", crash)
  }

  @Test
  fun anAbortMessageLosesWhatIsPrivate() {
    assertEquals("open failed: [path]", abortLine("open failed: /storage/emulated/0/Music/Don't Stop - Ana.mp3"))
    assertEquals("open failed: [path]", abortLine("open failed: file:///sdcard/My Music/a b.mp3 (ENOENT)"))
    assertEquals("GET [url] failed", abortLine("GET https://example.com/u/ana?id=7 failed"))
    assertEquals("user [email] signed out", abortLine("user ana.b+c@example.com signed out"))
    assertEquals("token=[redacted] rejected", abortLine("token=abc123 rejected"))
    assertEquals("cache [path] is full", abortLine("cache /cache/ana/x is full"))
  }

  @Test
  fun anAbortMessageKeepsTheSourceFileAndJniSignatures() {
    assertEquals("[path]/Value.cpp:12: assertion failed", abortLine("/root/build/jsi/Value.cpp:12: assertion failed"))
    assertEquals("[path]/Value.cpp:12: assertion failed", abortLine("../../jsi/Value.cpp:12: assertion failed"))
    assertEquals("no method (Ljava/lang/String;)V", abortLine("no method (Ljava/lang/String;)V"))
  }

  @Test
  fun anAbortMessageIsCapped() {
    val line = abortLine("x".repeat(100_000))!!

    assertEquals("x".repeat(500) + "…", line)
  }
}
