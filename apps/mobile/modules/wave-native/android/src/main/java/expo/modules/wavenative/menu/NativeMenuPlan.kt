package expo.modules.wavenative.menu

import android.graphics.Color
import org.json.JSONObject

/** One row of a native menu, as Core's `nativeMenuPlan` published it. */
data class NativeMenuRow(
  val action: String,
  val label: String,
  val destructive: Boolean,
  /** False for a reserved row still waiting (#1644): drawn faded, never focusable or tappable. */
  val enabled: Boolean = true,
)

/**
 * Core's item-action plan for one item (`packages/core/src/nativeMenuPlan.ts`): its identity,
 * the revision every tap must name, the heading and the rows. The host never decides which
 * actions exist; it draws this and refuses taps on any other revision.
 */
data class NativeMenuPlan(
  val item: String,
  val revision: Long,
  val title: String,
  val rows: List<NativeMenuRow>,
) {
  /** Whether the host can draw it: an identity, a revision, labelled rows, each action once. */
  val valid: Boolean get() = item.isNotBlank() && revision >= 1 && rows.size <= MAX_ROWS &&
    rows.all { it.action.isNotBlank() && it.label.isNotBlank() } &&
    rows.map { it.action }.toSet().size == rows.size

  companion object {
    /** Core's `NATIVE_MENU_ROWS`: the host's row pool holds this many rows and no more. */
    const val MAX_ROWS = 32

    /** Core's plan as JSON (`{ item, revision, title, rows: [{ action, label, destructive, enabled }] }`). */
    fun fromJson(json: JSONObject): NativeMenuPlan? = runCatching {
      val rows = json.getJSONArray("rows")
      NativeMenuPlan(json.getString("item"), json.getLong("revision"), json.getString("title"),
        (0 until rows.length()).map {
          val row = rows.getJSONObject(it)
          NativeMenuRow(row.getString("action"), row.getString("label"),
            row.optBoolean("destructive"), row.optBoolean("enabled", true))
        })
    }.getOrNull()?.takeIf { it.valid }
  }
}

/** A tap the host accepted: the action, on the revision it was drawn from, once per gesture. */
data class NativeMenuCommand(val item: String, val revision: Long, val action: String, val gesture: Long)

/** The app's colour tokens, resolved to integers once and cached by the host. */
data class NativeMenuTheme(
  val surface: Int,
  val ink: Int,
  val danger: Int,
  val hairline: Int,
  val scrim: Int,
) {
  companion object {
    val DEFAULT = NativeMenuTheme(Color.WHITE, Color.BLACK, Color.RED, 0x1F000000, Color.BLACK)

    /** The JS tokens as `processColor` gives them: surface, foreground, destructive, separator, scrim. */
    fun fromJson(json: JSONObject): NativeMenuTheme {
      val ink = json.optInt("ink", DEFAULT.ink)
      return NativeMenuTheme(json.optInt("surface", DEFAULT.surface), ink,
        json.optInt("danger", ink), json.optInt("hairline", DEFAULT.hairline),
        json.optInt("scrim", DEFAULT.scrim))
    }
  }
}

/** Timing of one presentation, for the perf runner's long-press marks. */
sealed class NativeMenuTiming {
  abstract val gesture: Long

  /**
   * The bridge event every native menu target sends for this mark: a phase's name and time, or the
   * presentation from the hold's [inputMs] to the frame that drew it; [binding] names the row.
   */
  fun event(inputMs: Double, binding: String? = null): Map<String, Any> {
    val event = when (this) {
      is Phase -> mutableMapOf<String, Any>("phase" to name, "gesture" to gesture.toDouble(), "atMs" to atMs)
      is Presented -> mutableMapOf<String, Any>("inputMs" to inputMs, "readyMs" to readyMs, "gesture" to gesture.toDouble())
        .apply { drawMs?.let { put("drawMs", it) } }
    }
    binding?.let { event["binding"] = it }
    return event
  }

  /** `open`, `focus` (the first action took focus) or `dismiss`, at [atMs] (monotonic ms). */
  data class Phase(override val gesture: Long, val name: String, val atMs: Double) : NativeMenuTiming()
  /** The sheet was actionable at [readyMs]; [drawMs] is the frame that showed it, or null unverified. */
  data class Presented(override val gesture: Long, val readyMs: Double, val drawMs: Double?) : NativeMenuTiming()
}
