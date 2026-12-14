package expo.modules.wavenative.playlists

/** Small immutable row data accepted by the recycled Playlists viewport. */
data class PlaylistViewportRow(
  val id: Long,
  val title: String,
  val detail: String,
  val covers: List<String> = emptyList(),
  val description: String = "$title, $detail",
  val trailing: String = "",
  val playing: Boolean = false,
  val starred: Boolean = false,
  val downloaded: Boolean = false,
  val explicit: Boolean = false,
  val dimmed: Boolean = false,
  val checkable: Boolean = true,
  val progress: Int? = null,
  val left: PlaylistSwipeAction? = null,
  val right: PlaylistSwipeAction? = null,
) {
  fun enabled(selecting: Boolean) = !selecting || checkable

  // Presentation, including download text and accessibility descriptions, can change mid-hold.
  fun sameTarget(other: PlaylistViewportRow) = id == other.id && title == other.title &&
    checkable == other.checkable && left == other.left && right == other.right
}

data class PlaylistSwipeAction(val action: String, val label: String, val accessibilityLabel: String)

/** Lock the first axis outside touch slop until release or cancellation. Distances use pixels,
 * velocity uses dp/s, matching Core's resolveRowSwipe. */
class PlaylistSwipe {
  private var pending = false
  private var horizontal = false

  fun start() { pending = true; horizontal = false }
  fun cancel() { pending = false; horizontal = false }

  fun move(dx: Float, dy: Float, slop: Int): Boolean {
    if (pending && maxOf(kotlin.math.abs(dx), kotlin.math.abs(dy)) > slop) {
      pending = false
      horizontal = kotlin.math.abs(dx) > kotlin.math.abs(dy)
    }
    return horizontal
  }

  fun armed(dx: Float, width: Int): String? =
    if (!horizontal || width <= 0 || kotlin.math.abs(dx) < width / 3f) null
    else if (dx < 0) "left" else "right"

  fun release(dx: Float, width: Int, velocity: Float): String? {
    val side = armed(dx, width)
    cancel()
    return if (kotlin.math.abs(velocity) >= 600f && velocity * dx < 0f) null else side
  }
}

/**
 * Bounded source snapshot and visible range math for the native playlist viewport. Product
 * ordering and filtering remain owned by Core/mobile; this class only retains published rows.
 */
class PlaylistViewportModel(
  private val maxRows: Int = 10_000,
  private val overscan: Int = 4,
) {
  private var current: List<PlaylistViewportRow> = emptyList()

  init {
    require(maxRows > 0)
    require(overscan >= 0)
  }

  @Synchronized fun publish(rows: List<PlaylistViewportRow>): Boolean {
    if (rows.size > maxRows || rows.any { it.id < 0 || it.title.isBlank() }) return false
    if (rows.map { it.id }.toSet().size != rows.size) return false
    current = rows.toList()
    return true
  }

  @Synchronized fun rows(): List<PlaylistViewportRow> = current

  fun range(firstVisible: Int, lastVisible: Int, count: Int): IntRange {
    if (count <= 0 || firstVisible < 0 || lastVisible < firstVisible) return 0..-1
    return (firstVisible - overscan).coerceAtLeast(0)..(lastVisible + overscan).coerceAtMost(count - 1)
  }
}
