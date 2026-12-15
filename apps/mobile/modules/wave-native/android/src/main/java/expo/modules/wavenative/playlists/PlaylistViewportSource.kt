package expo.modules.wavenative.playlists

import android.os.Handler
import android.os.Looper
import android.os.Process
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.wavenative.menu.NativeMenuRow
import expo.modules.wavenative.menu.NativeMenuTheme
import java.util.WeakHashMap
import java.util.concurrent.Executors

/**
 * One list's dataset (#2252), named by the key its JS publisher gave it: deltas are applied and
 * diffed on one background thread in the order published, then posted to the UI thread for the
 * list showing it. It outlives a view (a tab's list recreated keeps its rows) until released, or
 * until its React context goes ([PlaylistViewportSources.close]).
 */
class PlaylistViewportSource internal constructor(private val post: (Runnable) -> Unit, private val run: (Runnable) -> Unit) {
  val model = PlaylistViewportModel()
  private var host: PlaylistViewportHost? = null
  @Volatile private var closed = false

  /**
   * Applies [update] off the UI thread; the list showing this source gets it diffed, and reports
   * what it cost each side: [decodeMs] converting it from JS, the diff, and the UI thread's apply.
   */
  fun publish(update: PlaylistViewportUpdate, decodeMs: Double = 0.0) = run(Runnable {
    if (closed) return@Runnable
    val started = System.nanoTime()
    val applied = model.apply(update) ?: return@Runnable
    val cost = PlaylistPublishCost(decodeMs, (System.nanoTime() - started) / 1e6, update.upserts.size)
    post(Runnable { if (!closed) host?.apply(applied, cost) })
  })

  /**
   * Shows this source in [next] (UI thread): it takes the whole current state at once. A delta
   * still in flight lands on it after, checked against the state it took (`PlaylistViewportHost.apply`).
   */
  fun attach(next: PlaylistViewportHost) {
    if (closed) return
    host = next
    next.show(model.current)
  }

  fun detach(from: PlaylistViewportHost) {
    if (host === from) host = null
  }

  /** Forgotten: nothing it is sent reaches a list any more. */
  internal fun close() {
    closed = true
    host = null
  }
}

/** What one publish cost off the UI thread: its conversion, its diff, and the rows it carried. */
class PlaylistPublishCost(val decodeMs: Double, val diffMs: Double, val rows: Int)

/**
 * Every list's source, by the React context ([owner]) that published it: a JS reload drops its
 * context's sources ([close]) though JS never released them, and a context collected without
 * closing takes them with it.
 */
object PlaylistViewportSources {
  private val owners = WeakHashMap<Any, HashMap<String, PlaylistViewportSource>>()
  private val main = Handler(Looper.getMainLooper())
  private val worker = Executors.newSingleThreadExecutor { task ->
    Thread({
      Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND)
      task.run()
    }, "wave-playlist-viewport").apply { isDaemon = true }
  }

  fun of(owner: Any, key: String): PlaylistViewportSource = synchronized(owners) {
    owners.getOrPut(owner) { HashMap() }.getOrPut(key) {
      PlaylistViewportSource({ main.post(it) }, { worker.execute(it) })
    }
  }

  fun release(owner: Any, key: String) = synchronized(owners) { owners[owner]?.remove(key) }?.close()

  /** [owner]'s context is gone: every source it published goes with it. */
  fun close(owner: Any) = synchronized(owners) { owners.remove(owner) }?.values?.forEach { it.close() }

  fun count(owner: Any): Int = synchronized(owners) { owners[owner]?.size ?: 0 }
}

/** A row's flags, as the publisher packs them. */
object PlaylistRowFlags {
  const val PLAYING = 1
  const val STARRED = 2
  const val DOWNLOADED = 4
  const val EXPLICIT = 8
  const val DIMMED = 16
  const val CHECKABLE = 32
}

/** Rows as columns: one list per field, so a thousand rows convert as a few typed arrays. */
class PlaylistRowsRecord : Record {
  @Field val ids: List<Double> = emptyList()
  @Field val titles: List<String> = emptyList()
  @Field val details: List<String> = emptyList()
  @Field val descriptions: List<String> = emptyList()
  @Field val trailings: List<String> = emptyList()
  @Field val covers: List<List<String>> = emptyList()
  @Field val flags: List<Int> = emptyList()
  /** Percent, or -1 for none. */
  @Field val progress: List<Int> = emptyList()
  /** Indices into the update's swipes, or -1. */
  @Field val left: List<Int> = emptyList()
  @Field val right: List<Int> = emptyList()
  /** Indices into the update's menus, or -1 while the row has no plan yet. */
  @Field val menus: List<Int> = emptyList()
  @Field val menuRevisions: List<Double> = emptyList()
  /** Each row's own Release Date entry, or "" for the catalogue's; empty: none has one. */
  @Field val releaseLabels: List<String> = emptyList()
}

class PlaylistSwipeRecord : Record {
  @Field val action: String = ""
  @Field val label: String = ""
  @Field val accessibilityLabel: String = ""
}

class PlaylistMenuRowRecord : Record {
  @Field val action: String = ""
  @Field val label: String = ""
  @Field val destructive: Boolean = false
  @Field val enabled: Boolean = true
}

class PlaylistModeRecord : Record {
  @Field val scope: String = ""
  @Field val menuPrefix: String = "row"
  @Field val grid: Boolean = false
  @Field val finding: Boolean = false
  @Field val query: String = ""
  @Field val reorderable: Boolean = false
  @Field val delay: Double = 500.0
  @Field val moveUp: String = ""
  @Field val moveDown: String = ""
  @Field val ink: Int = NativeMenuTheme.DEFAULT.ink
  @Field val secondary: Int = NativeMenuTheme.DEFAULT.ink
  @Field val highlight: Int = NativeMenuTheme.DEFAULT.ink
  @Field val danger: Int = NativeMenuTheme.DEFAULT.danger
  @Field val surface: Int = NativeMenuTheme.DEFAULT.surface
  @Field val hairline: Int = NativeMenuTheme.DEFAULT.hairline
  @Field val scrim: Int = NativeMenuTheme.DEFAULT.scrim
  /** Density-independent pixels. */
  @Field val initialOffset: Double = 0.0
  @Field val marks: List<Double> = emptyList()
  /** Density-independent pixels; 0 for none. */
  @Field val minHeight: Double = 0.0
}

/** One delta from JS (`publishPlaylistViewport`); see [PlaylistViewportUpdate]. */
class PlaylistUpdateRecord : Record {
  @Field val revision: Double = 0.0
  @Field val order: List<Double>? = null
  @Field val rows: PlaylistRowsRecord? = null
  @Field val swipes: List<PlaylistSwipeRecord> = emptyList()
  @Field val menus: List<List<PlaylistMenuRowRecord>> = emptyList()
  @Field val mode: PlaylistModeRecord? = null
  /** Whether [checked] is sent: null in it then means selection ended. */
  @Field val checks: Boolean = false
  @Field val checked: List<Double>? = null
  /** Where the list was ([PlaylistViewportEvents.anchor], in pixels), for its return. */
  @Field val restoreId: Double? = null
  @Field val restoreOffset: Double? = null

  /** The typed delta, on the converting (background) thread; [density] turns dp to pixels. */
  fun decode(density: Float): PlaylistViewportUpdate? {
    val swipeTable = swipes.map { PlaylistSwipeAction(it.action, it.label, it.accessibilityLabel) }
    val menuTable = menus.map { rows -> rows.map { NativeMenuRow(it.action, it.label, it.destructive, it.enabled) } }
    val columns = rows
    val upserts = if (columns == null) emptyList() else {
      val count = columns.ids.size
      val lists = listOf(columns.titles, columns.details, columns.descriptions, columns.trailings, columns.covers,
        columns.flags, columns.progress, columns.left, columns.right, columns.menus, columns.menuRevisions)
      if (lists.any { it.size != count }) return null
      val labels = columns.releaseLabels
      if (labels.isNotEmpty() && labels.size != count) return null
      List(count) { i ->
        val flags = columns.flags[i]
        PlaylistViewportRow(
          id = columns.ids[i].toLong(),
          title = columns.titles[i],
          detail = columns.details[i],
          covers = columns.covers[i].take(4),
          description = columns.descriptions[i],
          trailing = columns.trailings[i],
          playing = flags and PlaylistRowFlags.PLAYING != 0,
          starred = flags and PlaylistRowFlags.STARRED != 0,
          downloaded = flags and PlaylistRowFlags.DOWNLOADED != 0,
          explicit = flags and PlaylistRowFlags.EXPLICIT != 0,
          dimmed = flags and PlaylistRowFlags.DIMMED != 0,
          checkable = flags and PlaylistRowFlags.CHECKABLE != 0,
          progress = columns.progress[i].takeIf { it >= 0 },
          left = swipeTable.getOrNull(columns.left[i]),
          right = swipeTable.getOrNull(columns.right[i]),
          menu = menuTable.getOrNull(columns.menus[i]),
          menuRevision = columns.menuRevisions[i].toLong(),
          releaseLabel = labels.getOrNull(i) ?: "",
        )
      }
    }
    val mode = mode?.let {
      PlaylistViewportMode(scope = it.scope, menuPrefix = it.menuPrefix, grid = it.grid, finding = it.finding,
        query = it.query, reorderable = it.reorderable, delay = it.delay.toLong(), moveUp = it.moveUp,
        moveDown = it.moveDown, ink = it.ink, secondary = it.secondary, highlight = it.highlight, danger = it.danger,
        theme = NativeMenuTheme(it.surface, it.ink, it.danger, it.hairline, it.scrim),
        initialOffset = (it.initialOffset * density).toInt(), marks = it.marks.map { mark -> (mark * density).toInt() },
        minHeight = (it.minHeight * density).toInt())
    }
    val restore = restoreId?.let { id -> PlaylistAnchor(id.toLong(), (restoreOffset ?: 0.0).toInt()) }
    return PlaylistViewportUpdate(revision.toLong(), order?.let { ids -> LongArray(ids.size) { ids[it].toLong() } },
      upserts, mode, if (checks) PlaylistChecks(checked?.mapTo(HashSet()) { it.toLong() }) else null, restore)
  }
}
