package expo.modules.wavenative

import java.util.concurrent.atomic.AtomicLong

/**
 * The process-wide sequence numbering every native gesture a view hands to JavaScript: a menu
 * hold, a tap that opens a row, a swipe, a move. JavaScript drops a command whose gesture is older
 * than the newest it has seen, so every native target takes its numbers from here.
 */
object NativeGestures {
  private val sequence = AtomicLong()

  /** The next gesture's number, above every one handed out before. */
  fun next(): Long = sequence.incrementAndGet()
}
