package dev.wave.windows

import android.app.Activity
import android.app.Instrumentation
import android.os.Bundle
import android.os.Process
import android.os.SystemClock
import expo.modules.wavenative.normalize.BeatEdge
import expo.modules.wavenative.normalize.FileBeat
import expo.modules.wavenative.normalize.FilePcm
import expo.modules.wavenative.normalize.TrackClock
import expo.modules.wavenative.normalize.WholeEdges
import java.io.File
import kotlin.math.abs

/** Run dev.wave.windows/.WindowTest with the Android instrument test runner.
 * Reads test assets only, with no audio output. */
class WindowTest : Instrumentation() {
  override fun onCreate(arguments: Bundle?) {
    super.onCreate(arguments)
    start()
  }

  /** The same end, from the decode of the whole file that measures loudness. */
  private fun whole(path: String, tail: Boolean): BeatEdge? {
    val edges = WholeEdges(!tail, tail)
    FilePcm.read(path, { false }) { extractor, format ->
      edges.correction = TrackClock.of(extractor, format).startMs
      FilePcm.Sink { pcm, encoding, rate, channels ->
        edges.add(pcm, encoding, rate, channels)
        true
      }
    }
    return if (tail) edges.tail() else edges.head()
  }

  override fun onStart() {
    Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND)
    val result = Bundle()
    val failures = mutableListOf<String>()
    val decoders = Decoders(result)
    for ((name, gap) in mapOf("pulse.mp3" to 500, "pulse.flac" to 400, "pulse.m4a" to 625,
      "fragmented.m4a" to 625, "download-37.m4a" to 500, "download-41.m4a" to 500, "download-47.m4a" to 500, "vbr.mp3" to 500, "pulse.ogg" to 500, "tone.flac" to 0)) {
      if (!decoders.work(if (name == "pulse.mp3") "start" else "before $name")) break
      val file = File(context.cacheDir, name)
      context.assets.open(name).use { input -> file.outputStream().use { input.copyTo(it) } }
      val seconds = name.substringAfter('-', "37").substringBefore('.').toInt()
      for ((tail, wholeFile) in listOf(false to false, true to false, false to true, true to true)) {
        val key = "$name-${if (tail) "tail" else "head"}${if (wholeFile) "-whole" else ""}"
        try {
          val started = SystemClock.elapsedRealtime()
          val measured = if (wholeFile) whole(file.path, tail) else FileBeat.measure(file.path, tail) { false }
          if (measured == null && tail && !wholeFile && name == "vbr.mp3") {
            // Its seek table is coarse: no edge, so a plain fade, is right. A misplaced one isn't.
            result.putString(key, "not placed")
            continue
          }
          val edge = checkNotNull(measured)
          result.putString(key, "${SystemClock.elapsedRealtime()-started}ms $edge")
          if (gap == 0) {
            check(edge.confidence < .6)
          } else {
            val origin = when (name) {
              "pulse.mp3", "vbr.mp3" -> 250 - 529.0 / 48
              // No edit list, so the player plays the encoder's first packet too.
              "fragmented.m4a" -> 250 + 1024.0 / 48
              else -> 250.0
            }
            val expected = origin + if (tail) (seconds - 2) * 1000 / gap * gap else 0
            check(edge.confidence >= .75)
            check(abs(edge.periodMs!! - gap) <= 3)
            check(abs(edge.beatMs!! - expected) <= 4)
            check(abs(edge.trimMs!! - expected - if (tail) 20 else 0) <= 4)
          }
        } catch (e: Exception) {
          failures.add("$key $e")
        }
      }
    }
    if (!decoders.work("end")) failures.add("no decoder")
    result.putString("failures", failures.joinToString())
    finish(if (failures.isEmpty()) Activity.RESULT_OK else Activity.RESULT_CANCELED, result)
  }
}
