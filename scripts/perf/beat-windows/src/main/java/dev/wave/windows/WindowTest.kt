package dev.wave.windows

import android.app.Activity
import android.app.Instrumentation
import android.os.Bundle
import android.os.Process
import android.os.SystemClock
import expo.modules.wavenative.normalize.FileBeat
import java.io.File
import kotlin.math.abs

/** Run dev.wave.windows/.WindowTest with the Android instrument test runner.
 * Reads test assets only, with no audio output. */
class WindowTest : Instrumentation() {
  override fun onCreate(arguments: Bundle?) {
    super.onCreate(arguments)
    start()
  }

  override fun onStart() {
    Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND)
    val result = Bundle()
    val failures = mutableListOf<String>()
    for ((name, gap) in mapOf("pulse.mp3" to 500, "pulse.flac" to 400, "pulse.m4a" to 625,
      "pulse.ogg" to 500, "tone.flac" to 0)) {
      val file = File(context.cacheDir, name)
      context.assets.open(name).use { input -> file.outputStream().use { input.copyTo(it) } }
      for (tail in listOf(false, true)) {
        val key = "$name-${if (tail) "tail" else "head"}"
        try {
          val started = SystemClock.elapsedRealtime()
          val edge = checkNotNull(FileBeat.measure(file.path, tail) { false })
          result.putString(key, "${SystemClock.elapsedRealtime()-started}ms $edge")
          if (gap == 0) {
            check(edge.confidence < .6)
          } else {
            val origin = if (name == "pulse.mp3") 250 - 529.0 / 48 else 250.0
            val expected = origin + if (tail) 35000 / gap * gap else 0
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
    result.putString("failures", failures.joinToString())
    finish(if (failures.isEmpty()) Activity.RESULT_OK else Activity.RESULT_CANCELED, result)
  }
}
