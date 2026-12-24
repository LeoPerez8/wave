package expo.modules.wavenative.player

import androidx.media3.common.Player

/**
 * The laps of a repeated song (Repeat One, or Repeat All with one song), told by [PlaybackService]
 * to [WavePlayerModule] in one process: each lap is a play of its own. The controller can't tell
 * them: Media3 leaves out a jump equal to the last one it told, and every lap jumps from the song's
 * end to its start, so it hears only the first (#2775). Main thread only.
 */
class Repeats {
  interface Listener {
    /** Entry [key] played to its end and starts again. */
    fun repeated(key: String)

    /** The lap that [repeated] told of plays: at once, or when its stream has loaded. */
    fun lapPlays(key: String)
  }

  var listener: Listener? = null
  private var starting = false

  /** The session's player is on [key], [playing] or not. [moved]: it just got there; [repeated]: by repeating it. */
  fun update(key: String?, moved: Boolean, repeated: Boolean, playing: Boolean) {
    if (moved) starting = repeated && key != null
    if (!starting || key == null) return
    if (moved) listener?.repeated(key)
    if (playing) {
      starting = false
      listener?.lapPlays(key)
    }
  }

  companion object {
    /** The session's player's. */
    val session = Repeats()

    /**
     * Whether a controller's move to [key], for Media3's [reason], is a repeat of the entry it was
     * on ([heard]), which the service tells. Media3 also names a crossfade's handoff a repeat, to
     * another entry unless its number ([fade]) says so.
     */
    fun toldByService(reason: Int, key: String?, heard: String?, fade: Int?): Boolean =
      reason == Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT && key == heard && fade == null

    /**
     * What JS is told as entry [key]'s lap plays, from the controller's own [state], which may have
     * nothing to say of this lap or still show the end of the one before. Null when the controller
     * has left [key]. It shows a pause before the player gets it, and says no more once it does, so
     * that pause stands; a play it hasn't heard of yet it tells later itself.
     */
    fun lapState(key: String, state: Map<String, Any?>): Map<String, Any?>? {
      if ((state["item"] as? Map<*, *>)?.get("id") != key) return null
      return state + mapOf("status" to "ready", "isPlaying" to (state["playWhenReady"] == true), "positionMs" to 0.0)
    }
  }
}
