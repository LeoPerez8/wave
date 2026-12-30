package expo.modules.wavenative.player

import android.content.Context
import android.content.SharedPreferences

/** An overlap as it begins: the song it moved to, its number ([CrossfadeHandoff.fade]), length and beat. */
data class CrossfadeStart(
  val key: String?,
  val fade: Int,
  /** The uptime clock, which the app's frames run on. */
  val startedAt: Long,
  val lengthMs: Long,
  val beatInMs: Double?,
  val periodMs: Double?,
)

/**
 * What [PlaybackService]'s [Crossfade] and [WavePlayerModule] share, in one
 * process, on the main thread: the overlap JS chose, kept on disk so the
 * service fades without JS (a cold start from Auto or the media controls),
 * and what the module tells JS about an overlap.
 */
object CrossfadeLink {
  private const val PREFS = "wave_crossfade"
  private const val OVERLAP_KEY = "overlapMs"

  private var prefs: SharedPreferences? = null

  fun init(context: Context) {
    if (prefs == null) prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
  }

  /** The overlap JS last chose, in ms (Core's `crossfadeDuration`); 0 is off. */
  val overlapMs: Long
    get() = prefs?.getLong(OVERLAP_KEY, 0L) ?: 0L

  /** Null selects the original duration in seconds. */
  val smartBeats: Int?
    get() = if (prefs?.getBoolean("smart", true) == false) null else prefs?.getInt("beats", 0) ?: 0

  fun setSmart(enabled: Boolean, beats: Int) {
    prefs?.edit()?.putBoolean("smart", enabled)?.putInt("beats", beats.coerceIn(-3, 3))?.apply()
    onOverlapChanged?.invoke(overlapMs)
  }

  /** The service follows the overlap while it runs. */
  var onOverlapChanged: ((Long) -> Unit)? = null

  fun setOverlap(ms: Long) {
    val overlap = ms.coerceAtLeast(0L)
    prefs?.edit()?.putLong(OVERLAP_KEY, overlap)?.apply()
    onOverlapChanged?.invoke(overlap)
  }

  /** The service's move as an overlap starts, which the module reports as `crossfade`. */
  val handoff = CrossfadeHandoff()

  /** Whether the service's song fading out sounds, which the module reports with the player's state. */
  var fadePlaying: (() -> Boolean)? = null

  /** The module tells JS as an overlap begins, ahead of the controller hearing of its move. */
  var onFadeStarted: ((CrossfadeStart) -> Unit)? = null

  /**
   * The module tells JS when the song fading out, entry `key`, went silent or was cut off
   * (wall-clock ms), with the overlap's number ([CrossfadeHandoff.fade]).
   */
  var onFadeEnded: ((key: String?, fade: Int, at: Long) -> Unit)? = null

  /**
   * The entry whose next song JS is still searching (an unsearched queue entry the player doesn't
   * hold, Core's `searchingAfter`), or null. While the player is on it, its next song isn't ready:
   * the crossfade keeps it at full volume rather than fade into the song after the one searched.
   */
  var searchingAfter: String? = null

  /**
   * Whether the app paused the player while the song it moves to is searched
   * (Core's playing walk), until play is pressed again, the app pauses for
   * another reason, or play or pause comes from anywhere else (the
   * notification, a headset, Android Auto). For the app log's crossfade lines.
   */
  var pausedForSearch = false

  /** Who asked for the player's next move or seek, for the app log's crossfade lines. */
  val causes = CrossfadeCauses()
}

/**
 * The entry the service moved to as an overlap started, until the module hears
 * of the move over the controller, a little later. Moves heard before it (a
 * sync or playlist change still on its way) leave it waiting; one that never
 * arrives is forgotten after [WAIT_MS], so a later move to that entry isn't
 * taken for it. Times are elapsed-realtime ms.
 *
 * Each overlap has a number, told to JS with its move and with its fade's end: the end can come
 * before the move, or once the song that faded out plays again, and an entry's key is then the same.
 */
class CrossfadeHandoff {
  private var key: String? = null
  private var markedAtMs = 0L

  /** The number of the last overlap; one ends before the next starts. */
  var fade = 0
    private set

  fun mark(key: String, nowMs: Long) {
    fade++
    this.key = key
    markedAtMs = nowMs
  }

  /** The overlap's number if the move to [itemId] is its own, once per [mark]; null otherwise. */
  fun take(itemId: String?, nowMs: Long): Int? {
    val waiting = key ?: return null
    if (nowMs - markedAtMs > WAIT_MS) {
      clear()
      return null
    }
    if (itemId != waiting) return null
    clear()
    return fade
  }

  fun clear() {
    key = null
  }

  private companion object {
    /** Far longer than the controller takes to hear of a move. */
    const val WAIT_MS = 2000L
  }
}
