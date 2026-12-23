package expo.modules.wavenative.player

/**
 * How long the session's player has played the song it is on, kept by [PlaybackService] for
 * [WavePlayerModule] to report: the player also plays while JS is away (a queue it resumed itself,
 * a JS restart), and the play history takes what it missed from here (#2643). Main thread only.
 */
class PlayerListening {
  /** One play: when it first played, how long it did before [playingSinceMs], and since when it plays, or null. */
  data class Play(val startedAtMs: Long, val listenedMs: Long, val playingSinceMs: Long?)

  private var key: String? = null
  private var play: Play? = null
  private var over = false

  /**
   * The player is on [key], [playing] or not. [moved]: it just got there, or repeats it. [over]: it
   * ended or failed, so playing it again is another play. Wall-clock ms.
   */
  fun update(key: String?, playing: Boolean, moved: Boolean, over: Boolean, nowMs: Long) {
    if (moved || key != this.key || (playing && this.over)) play = null
    val before = play
    val since = before?.playingSinceMs
    if (playing && key != null) {
      if (since == null) play = Play(before?.startedAtMs ?: nowMs, before?.listenedMs ?: 0L, nowMs)
    } else if (before != null && since != null) {
      play = Play(before.startedAtMs, before.listenedMs + (nowMs - since).coerceAtLeast(0L), null)
    }
    this.over = !playing && (over || this.over)
    this.key = key
  }

  /** Entry [key]'s play; null when it hasn't played. */
  fun of(key: String?): Play? = play.takeIf { key == this.key }

  companion object {
    /** The session's player's. */
    val session = PlayerListening()
  }
}
