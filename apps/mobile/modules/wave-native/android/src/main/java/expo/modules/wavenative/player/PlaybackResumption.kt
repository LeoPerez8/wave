package expo.modules.wavenative.player

import expo.modules.wavenative.yt.YtMedia

/** What the session sets on the player to resume: the items, where to start, and repeat. */
data class Resumption<T>(
  val items: List<T>,
  val startIndex: Int,
  val positionMs: Long,
  /** The player's repeat mode (`Player.REPEAT_MODE_*`). */
  val repeatMode: Int,
  /** Where the resumed plays come from (`phone` or `auto`). */
  val source: String,
)

/** Turns the last snapshot into Media3's playback resumption (see [PlaybackService]). */
object PlaybackResumption {
  /**
   * The resumption for [snapshot], with each item built by [build]; null when
   * there's nothing to resume. A current item that isn't there anymore starts
   * the first one from the top. Plays resumed [byAuto] come from Auto;
   * otherwise from wherever the queue was started. The player runs the queue's
   * repeat until JS is up: a long queue's window then repeats instead of ending,
   * and JS, adopting the whole queue, takes the player's repeat over. With YT Music off
   * ([streamsOff]) a streamed current item gives way as in Core's `restorePlayback`: to the next
   * item that can play, round to the first with Repeat All, and with none it stays.
   */
  fun <T> plan(snapshot: ResumeSnapshot?, byAuto: Boolean, streamsOff: Boolean = false, build: (ResumeItem) -> T): Resumption<T>? {
    if (snapshot == null || snapshot.items.isEmpty()) return null
    val saved = snapshot.index in snapshot.items.indices
    val index = if (saved) snapshot.index else 0
    val start = if (streamsOff) playableFrom(snapshot, index) ?: index else index
    val known = saved && start == index
    return Resumption(
      items = snapshot.items.map(build),
      startIndex = start,
      positionMs = if (known) snapshot.positionMs.coerceAtLeast(0) else 0,
      repeatMode = PlayerEvents.repeatMode(snapshot.repeat),
      source = if (byAuto) "auto" else snapshot.source,
    )
  }

  /** The first item from [index] on that isn't streamed. */
  private fun playableFrom(snapshot: ResumeSnapshot, index: Int): Int? {
    val ahead = index until snapshot.items.size
    val order = if (snapshot.repeat == "all") ahead + (0 until index) else ahead.toList()
    return order.firstOrNull { YtMedia.videoIdOf(snapshot.items[it].path) == null }
  }
}
