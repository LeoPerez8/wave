package expo.modules.wavenative.player

/** What [SilencePause] reads and drives: the service's player and the phone's audio. */
interface SilencePauseHost {
  /** Elapsed-realtime ms, which counts deep sleep. */
  val nowMs: Long

  /** Whether the session's player is sounding now, not paused, held or loading. */
  val playing: Boolean

  /** The queue entry the player is on. */
  val key: String?

  /** Whether the media volume of the output music plays on is at 0. */
  val silent: Boolean

  /** The ids of the connected outputs other than the phone's own speaker. */
  val outputs: Set<Int>

  /** Whether another app's music or game is playing, which a resume would take over. */
  val otherAudio: Boolean

  fun pause()

  fun resume()

  /** Calls [SilencePause.check] after [delayMs], in place of the last call asked for; null: none. */
  fun schedule(delayMs: Long?)

  /** The wait for the volume ended with nobody ending it. */
  fun gaveUp()
}

/**
 * Pauses when the media volume stays at 0 and plays on when it rises again within ten minutes
 * (docs/spec/playback.md, story 32a). Runs on the main thread.
 */
class SilencePause(private val host: SilencePauseHost) {
  private data class Wait(val key: String?, val outputs: Set<Int>, val expiresAtMs: Long)

  private var silentSinceMs: Long? = null

  /** The owner pressed play at 0: it plays until the volume rises and drops to 0 again. */
  private var allowed = false

  /** The next play is the service going on by itself, so it doesn't allow the silence. */
  private var goingOn = false

  /** Paused while the next song is searched: finding it plays on, with nobody asking for it. */
  private var searching = false
  private var wait: Wait? = null

  /** Paused by the volume, and to play on if it rises in time. */
  val waiting get() = wait != null

  /** The service is about to play, or paused to play on, with nobody asking for it. */
  fun goingOnByItself() {
    goingOn = true
  }

  /** The app paused, [forSearch] or because the owner did; another controller's play or pause counts as the owner's. */
  fun paused(forSearch: Boolean) {
    searching = forSearch
  }

  /** The queue went on to its next song by itself, perhaps as the pause landed: the wait goes with it. */
  fun movedOn() {
    wait = wait?.copy(key = host.key)
  }

  /** Another player took the session, playing already, so it reports no play of its own. */
  fun handedOver() {
    goingOn = false
    host.schedule(0)
  }

  /** The car connected or disconnected, which the outputs may not show. */
  fun outputChanged() {
    if (wait != null) giveUp()
  }

  /** The player was told to play. */
  fun played() {
    wait = null
    if (!goingOn && !searching) allowed = host.silent
    goingOn = false
    searching = false
    check()
  }

  /** The owner played, paused, skipped or sought. */
  fun ownerCommand() {
    wait = null
    goingOn = false
    check()
  }

  /** Looks at the volume, the outputs and the player again: any of them changed, or time passed. */
  fun check() {
    val now = host.nowMs
    val silent = host.silent
    if (!silent) {
      silentSinceMs = null
      allowed = false
    }
    val since = if (silent) silentSinceMs ?: now.also { silentSinceMs = it } else null
    val waited = wait
    when {
      waited != null -> checkWait(waited, silent, now)
      since == null || allowed || !host.playing -> host.schedule(null)
      now - since < SILENT_MS -> host.schedule(since + SILENT_MS - now)
      else -> {
        wait = Wait(host.key, host.outputs, now + WAIT_MS)
        host.schedule(WAIT_MS)
        host.pause()
      }
    }
  }

  private fun checkWait(waited: Wait, silent: Boolean, now: Long) {
    if (host.key != waited.key) return end()
    if (now >= waited.expiresAtMs || host.outputs != waited.outputs) return giveUp()
    if (silent) return host.schedule(waited.expiresAtMs - now)
    if (host.otherAudio) return giveUp()
    end()
    host.resume()
  }

  private fun end() {
    wait = null
    host.schedule(null)
  }

  private fun giveUp() {
    end()
    host.gaveUp()
  }

  private companion object {
    /** Passing through 0 on the way back up doesn't cut the music. */
    const val SILENT_MS = 1_000L

    /** As long as a stream waits for the network ([StreamReconnectPolicy]). */
    const val WAIT_MS = 600_000L
  }
}
