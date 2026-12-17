package expo.modules.wavenative.download

import android.os.Process
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Android's thread priorities for work off the UI thread: download work (#455), what
 * [BackgroundThreads] lower to, and the native views' decoders and workers.
 */
object ThreadPriority {
  /** Android's background thread priority (a nice value). */
  const val BACKGROUND = Process.THREAD_PRIORITY_BACKGROUND

  /** Lowers the calling thread to [BACKGROUND]. */
  fun lower() = Process.setThreadPriority(BACKGROUND)

  /**
   * One daemon thread named [name] running its queue in order at [BACKGROUND] priority: what a
   * native view's decoder or worker runs on, so it yields to the UI thread's frames.
   */
  fun worker(name: String): ExecutorService =
    Executors.newSingleThreadExecutor(BackgroundThreads(name, daemon = true, lower = ::lower))

  /**
   * Runs [work] at background priority on a thread download work borrows (a module's queue,
   * writing a song's lyrics and genre), then gives the thread its own priority back.
   */
  fun <T> during(
    get: () -> Int = { Process.getThreadPriority(Process.myTid()) },
    set: (Int) -> Unit = { Process.setThreadPriority(it) },
    work: () -> T,
  ): T {
    val own = runCatching(get).getOrNull()
    runCatching { set(BACKGROUND) }
    try {
      return work()
    } finally {
      if (own != null) runCatching { set(own) }
    }
  }
}
