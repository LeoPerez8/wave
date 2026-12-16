package expo.modules.wavenative.playlists

import androidx.recyclerview.widget.DiffUtil
import expo.modules.wavenative.menu.NativeMenuPlan
import expo.modules.wavenative.menu.NativeMenuRow
import expo.modules.wavenative.menu.NativeMenuTheme

/**
 * One row of a native Playlists list or playlist (#2252), typed and immutable: decoded once off
 * the UI thread from the list's delta, never parsed while binding. [menu] is the list's shared
 * plan rows the row's hold shows (null when it has none), under [menuRevision]: rows alike share
 * one, and [releaseLabel] is the row's own Release Date entry ("Released 4 Mar 2021"; empty for
 * the catalogue's), so a far row's hold has its whole plan too.
 */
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
  val menu: List<NativeMenuRow>? = null,
  val menuRevision: Long = 0,
  val releaseLabel: String = "",
) {
  fun enabled(selecting: Boolean) = !selecting || checkable
}

data class PlaylistSwipeAction(val action: String, val label: String, val accessibilityLabel: String)

/**
 * What changed between two publications of one row, as the subviews it touches: a bind with
 * these bits sets only those, so a download tick never rebinds the title, the gestures or the
 * cover. Zero is no change.
 */
class PlaylistRowChange(val bits: Int) {
  companion object {
    const val TEXT = 1
    const val COVER = 2
    const val MARKS = 4
    const val PLAYING = 8
    const val PROGRESS = 16
    const val DIMMED = 32
    /** The gesture target: swipes, checkability and the row's menu. */
    const val TARGET = 64
    /** The check, after the selection changed. */
    const val CHECK = 128
    const val ALL = TEXT or COVER or MARKS or PLAYING or PROGRESS or DIMMED or TARGET or CHECK

    fun between(old: PlaylistViewportRow, new: PlaylistViewportRow): Int {
      var bits = 0
      if (old.title != new.title || old.detail != new.detail || old.description != new.description) bits = bits or TEXT
      if (old.covers != new.covers) bits = bits or COVER
      if (old.trailing != new.trailing || old.starred != new.starred || old.downloaded != new.downloaded ||
        old.explicit != new.explicit) bits = bits or MARKS
      if (old.playing != new.playing) bits = bits or PLAYING or MARKS
      if (old.progress != new.progress) bits = bits or PROGRESS
      if (old.dimmed != new.dimmed) bits = bits or DIMMED
      if (old.checkable != new.checkable || old.left != new.left || old.right != new.right ||
        old.menu != new.menu || old.menuRevision != new.menuRevision || old.releaseLabel != new.releaseLabel)
        bits = bits or TARGET
      return bits
    }
  }
}

/** The list's state beyond its rows: everything a mode switch (Find, Select, a theme) changes. */
data class PlaylistViewportMode(
  /** Names the order and mode a row's plan holds in: it changes with both (`nativeRowMenuPlan`). */
  val scope: String = "",
  val menuPrefix: String = "row",
  val grid: Boolean = false,
  val finding: Boolean = false,
  val query: String = "",
  val reorderable: Boolean = false,
  val delay: Long = 500,
  val moveUp: String = "",
  val moveDown: String = "",
  val ink: Int = NativeMenuTheme.DEFAULT.ink,
  val secondary: Int = NativeMenuTheme.DEFAULT.ink,
  val highlight: Int = NativeMenuTheme.DEFAULT.ink,
  val danger: Int = NativeMenuTheme.DEFAULT.danger,
  val theme: NativeMenuTheme = NativeMenuTheme.DEFAULT,
  /** Where an unrestored list opens, in pixels: Find waits above the head until pulled down. */
  val initialOffset: Int = 0,
  /** Offsets (pixels) whose crossing the list reports at once: the compact title's, say. */
  val marks: List<Int> = emptyList(),
  /** The least the list's content is tall (pixels): Find's field can always scroll away. */
  val minHeight: Int = 0,
)

/** The checked rows while selecting; [ids] null when the list isn't selecting. */
data class PlaylistChecks(val ids: Set<Long>?)

/** Where a list was: the first row's id and its top, or (id -1) the head's offset. */
data class PlaylistAnchor(val id: Long, val offset: Int)

/**
 * One delta from the list's publisher, in the order published: [order] when the rows shown or
 * their order changed, [upserts] for rows new or changed, and the mode or checks when they did.
 * A row named by [order] must have been published, now or before.
 */
class PlaylistViewportUpdate(
  val revision: Long,
  val order: LongArray? = null,
  val upserts: List<PlaylistViewportRow> = emptyList(),
  val mode: PlaylistViewportMode? = null,
  val checked: PlaylistChecks? = null,
  val restore: PlaylistAnchor? = null,
)

/** One immutable state of a list: its rows in order, where each is, the mode and the checks. */
class PlaylistViewportState(
  val revision: Long,
  val rows: List<PlaylistViewportRow>,
  private val positions: Map<Long, Int>,
  val mode: PlaylistViewportMode,
  val checked: Set<Long>?,
) {
  fun positionOf(id: Long): Int = positions[id] ?: -1

  val selecting: Boolean get() = checked != null

  /** Whether rows can be dragged and moved: arranged by hand, not narrowed, not selecting. */
  val movable: Boolean get() = mode.reorderable && !mode.finding && !selecting

  /** The plan a hold on the row at [position] opens, as Core's `nativeRowMenuPlan` builds it. */
  fun planFor(position: Int): NativeMenuPlan? {
    val row = rows.getOrNull(position) ?: return null
    val planned = row.menu ?: return null
    val menu = if (row.releaseLabel.isEmpty()) planned
      else planned.map { if (it.action == RELEASE_DATE) it.copy(label = row.releaseLabel) else it }
    val moves = ArrayList<NativeMenuRow>(2)
    if (movable && position > 0 && mode.moveUp.isNotBlank()) moves += NativeMenuRow("moveUp", mode.moveUp, false)
    if (movable && position < rows.size - 1 && mode.moveDown.isNotBlank()) moves += NativeMenuRow("moveDown", mode.moveDown, false)
    val all = menu + moves.filter { move -> menu.none { it.action == move.action } }
    return NativeMenuPlan("${mode.menuPrefix}:${row.id}@${mode.scope}", row.menuRevision, row.title,
      all.take(NativeMenuPlan.MAX_ROWS)).takeIf { it.valid && it.rows.isNotEmpty() }
  }

  companion object {
    val EMPTY = PlaylistViewportState(0, emptyList(), emptyMap(), PlaylistViewportMode(), null)
    /** The entry a row's [PlaylistViewportRow.releaseLabel] names. */
    const val RELEASE_DATE = "releaseDate"
  }
}

/** A delta applied: the new state, the diff from [from] with each row's [PlaylistRowChange]. */
class PlaylistViewportApplied(
  val from: PlaylistViewportState,
  val state: PlaylistViewportState,
  /** Null when the rows didn't change, or [replaced]. */
  val diff: DiffUtil.DiffResult?,
  /** The rows were replaced wholesale: the adapter takes them as a new list. */
  val replaced: Boolean,
  /** Rows whose check changed while selecting went on. */
  val checkChanged: Set<Long>,
  /** The mode changed, or selection started or ended: every row's mode-bound subviews follow. */
  val modeChanged: Boolean,
  val restore: PlaylistAnchor?,
)

/**
 * The list's whole dataset, kept natively (#2252): no JS page window, so a fling never reaches a
 * row that isn't there. Deltas are applied and diffed on the publisher's thread, never the UI
 * thread; the result is posted for the adapter. Product order, filtering and actions stay the
 * publisher's (Core's): this only keeps what it published.
 */
class PlaylistViewportModel(private val maxRows: Int = 100_000) {
  /**
   * Every row published, shown or not: a narrowed order (Find) leaves the rest here for its
   * return, so they aren't sent again. The publisher keeps the same set (it never resends a row
   * it published unchanged), so neither forgets one while the list lives.
   */
  private val known = HashMap<Long, PlaylistViewportRow>()
  @Volatile var current: PlaylistViewportState = PlaylistViewportState.EMPTY
    private set

  @Synchronized fun apply(update: PlaylistViewportUpdate): PlaylistViewportApplied? {
    val from = current
    if (update.revision <= from.revision) return null
    if (update.upserts.any { it.id < 0 || it.title.isBlank() }) return null
    if (update.upserts.map { it.id }.toSet().size != update.upserts.size) return null
    val order = update.order
    if (order != null) {
      if (order.size > maxRows || known.size + update.upserts.size > maxRows * 2 || order.toSet().size != order.size) return null
      val incoming = update.upserts.associateBy { it.id }
      if (order.any { it !in known && it !in incoming }) return null
    }
    for (row in update.upserts) known[row.id] = row
    val ids = order ?: LongArray(from.rows.size) { from.rows[it].id }
    val rows = ArrayList<PlaylistViewportRow>(ids.size)
    val positions = HashMap<Long, Int>(ids.size * 2)
    ids.forEachIndexed { index, id ->
      rows += known.getValue(id)
      positions[id] = index
    }
    val mode = update.mode ?: from.mode
    val checked = if (update.checked != null) update.checked.ids else from.checked
    val state = PlaylistViewportState(update.revision, rows, positions, mode, checked)
    val touched = order != null || update.upserts.any { from.positionOf(it.id) >= 0 }
    // A wholesale change (a new sort, Find narrowing thousands) is a new list, not an edit:
    // diffing it would cost seconds, and every row is bound afresh either way.
    val replaced = touched && order != null && edits(from, ids) > MAX_EDITS
    val diff = if (!touched || replaced) null else DiffUtil.calculateDiff(Rows(from.rows, rows), order != null)
    val checkChanged = if (from.checked != null && checked != null)
      (from.checked - checked) + (checked - from.checked) else emptySet()
    val modeChanged = mode != from.mode || (from.checked == null) != (checked == null)
    current = state
    return PlaylistViewportApplied(from, state, diff, replaced, checkChanged, modeChanged, update.restore)
  }

  companion object {
    /** Past this many inserts, removals and moves a change replaces the list instead. */
    const val MAX_EDITS = 1500

    /**
     * A cheap bound on the edits from [from]'s order to [ids]: rows that left, rows that came,
     * and rows out of order (those off the longest run kept in order), in O(n log n).
     */
    fun edits(from: PlaylistViewportState, ids: LongArray): Int {
      val kept = IntArray(ids.size)
      var common = 0
      for (id in ids) {
        val at = from.positionOf(id)
        if (at >= 0) kept[common++] = at
      }
      val tails = IntArray(common)
      var run = 0
      for (i in 0 until common) {
        var low = 0
        var high = run
        while (low < high) {
          val mid = (low + high) ushr 1
          if (tails[mid] < kept[i]) low = mid + 1 else high = mid
        }
        tails[low] = kept[i]
        if (low == run) run++
      }
      return (from.rows.size - common) + (ids.size - common) + (common - run)
    }
  }

  private class Rows(val old: List<PlaylistViewportRow>, val new: List<PlaylistViewportRow>) : DiffUtil.Callback() {
    override fun getOldListSize() = old.size
    override fun getNewListSize() = new.size
    override fun areItemsTheSame(oldItemPosition: Int, newItemPosition: Int) = old[oldItemPosition].id == new[newItemPosition].id
    override fun areContentsTheSame(oldItemPosition: Int, newItemPosition: Int) = old[oldItemPosition] == new[newItemPosition]
    override fun getChangePayload(oldItemPosition: Int, newItemPosition: Int): Any =
      PlaylistRowChange(PlaylistRowChange.between(old[oldItemPosition], new[newItemPosition]))
  }
}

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
