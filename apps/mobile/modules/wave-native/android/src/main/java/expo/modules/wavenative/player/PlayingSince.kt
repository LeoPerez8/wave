package expo.modules.wavenative.player

/**
 * Since when the session's player has played its song without a break, kept by [PlaybackService]
 * for [WavePlayerModule] to report: a queue the player resumed itself plays before JS is up, and
 * the play history dates its first song from here (#2643). Main thread only.
 */
class PlayingSince {
  private var key: String? = null
  private var sinceMs: Long? = null

  /** The player is on [key], [playing] or not. [moved]: it just got there, or repeats it. Wall-clock ms. */
  fun update(key: String?, playing: Boolean, moved: Boolean, nowMs: Long) {
    if (!playing || key == null) {
      sinceMs = null
    } else if (sinceMs == null || moved || key != this.key) {
      sinceMs = nowMs
    }
    this.key = key
  }

  /** Since when entry [key] plays; null when it doesn't. */
  fun of(key: String?): Long? = sinceMs.takeIf { key == this.key }

  companion object {
    /** The session's player's. */
    val session = PlayingSince()
  }
}
