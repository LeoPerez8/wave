package expo.modules.wavenative.playlists

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.graphics.Color
import android.view.Gravity
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.TextView
import androidx.recyclerview.widget.GridLayoutManager
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.ListAdapter
import androidx.recyclerview.widget.RecyclerView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import org.json.JSONArray

/** Native recycled viewport. Rows are presentation data; actions and ordering remain in JS/Core. */
class PlaylistViewportView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onCommand by EventDispatcher()
  private val viewport = RecyclerView(context)
  private val model = PlaylistViewportModel()
  private val adapter = PlaylistAdapter(context)
  private var revision = 0L
  private var layout = "list"
  private var holdDelayMs = ViewConfiguration.getLongPressTimeout().toLong()

  init {
    viewport.layoutManager = GridLayoutManager(context, 1)
    viewport.adapter = adapter
    addView(viewport, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    adapter.onCommand = { id, action, atMs ->
      onCommand(mapOf("id" to id.toDouble(), "action" to action, "revision" to revision,
        "atMs" to atMs, "binding" to id.toString()))
    }
  }

  fun publishRows(json: String?) {
    val incoming = json?.let(::parseRows) ?: emptyList()
    if (!model.publish(incoming)) return
    revision++
    adapter.submit(model.rows())
  }

  fun setLayout(next: String?) {
    layout = next ?: "list"
    val columns = if (layout == "grid") 2 else 1
    val manager = viewport.layoutManager as? GridLayoutManager
    if (manager?.spanCount != columns) viewport.layoutManager = GridLayoutManager(context, columns)
  }

  fun setHoldDelay(next: Double?) {
    holdDelayMs = (next?.toLong() ?: ViewConfiguration.getLongPressTimeout().toLong()).coerceIn(100, 2000)
    adapter.holdDelayMs = holdDelayMs
  }

  private fun parseRows(json: String): List<PlaylistViewportRow> = runCatching {
    val items = JSONArray(json)
    List(items.length()) { index ->
      val item = items.getJSONObject(index)
      PlaylistViewportRow(item.getLong("id"), item.getString("title"), item.optString("detail"))
    }
  }.getOrDefault(emptyList())

  private class PlaylistAdapter(context: Context) : ListAdapter<PlaylistViewportRow, PlaylistHolder>(DIFF) {
    private val density = context.resources.displayMetrics.density
    private val handler = Handler(Looper.getMainLooper())
    var holdDelayMs = ViewConfiguration.getLongPressTimeout().toLong()
    var onCommand: ((Long, String, Double) -> Unit)? = null

    init { setHasStableIds(true) }
    fun submit(next: List<PlaylistViewportRow>) = submitList(next)
    override fun getItemId(position: Int) = getItem(position).id
    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): PlaylistHolder {
      val root = FrameLayout(parent.context).apply {
        setPadding((16 * density).toInt(), (8 * density).toInt(), (16 * density).toInt(), (8 * density).toInt())
        minimumHeight = (72 * density).toInt()
        isFocusable = true
        isClickable = true
      }
      val title = TextView(parent.context).apply { setTextColor(Color.WHITE); textSize = 16f; maxLines = 1 }
      val detail = TextView(parent.context).apply { setTextColor(0xffb3b3b3.toInt()); textSize = 12f; maxLines = 1 }
      root.addView(title, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP))
      root.addView(detail, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
      return PlaylistHolder(root, title, detail)
    }
    override fun onBindViewHolder(holder: PlaylistHolder, position: Int) {
      val row = getItem(position)
      holder.boundId = row.id
      holder.title.text = row.title
      holder.detail.text = row.detail
      holder.itemView.contentDescription = listOf(row.title, row.detail).filter(String::isNotBlank).joinToString(", ")
      holder.itemView.setOnClickListener { onCommand?.invoke(row.id, "open", SystemClock.uptimeMillis().toDouble()) }
      holder.itemView.setOnLongClickListener { false }
      holder.itemView.setOnTouchListener { view, event ->
        when (event.actionMasked) {
          MotionEvent.ACTION_DOWN -> {
            holder.downX = event.x
            holder.downY = event.y
            val id = holder.boundId
            holder.hold = Runnable {
              if (holder.boundId == id && holder.itemView.isAttachedToWindow) {
                holder.expired = true
                holder.holdExpiry = SystemClock.uptimeMillis()
                onCommand?.invoke(id, "hold", holder.holdExpiry.toDouble())
              }
            }
            handler.postDelayed(holder.hold!!, holdDelayMs)
          }
          MotionEvent.ACTION_MOVE -> if (kotlin.math.abs(event.x - holder.downX) > ViewConfiguration.get(view.context).scaledTouchSlop ||
            kotlin.math.abs(event.y - holder.downY) > ViewConfiguration.get(view.context).scaledTouchSlop) holder.cancelHold(handler)
          MotionEvent.ACTION_CANCEL, MotionEvent.ACTION_POINTER_DOWN -> holder.cancelHold(handler)
          MotionEvent.ACTION_UP -> {
            val held = holder.expired
            holder.cancelHold(handler)
            if (held) return@setOnTouchListener true
          }
        }
        false
      }
    }
    override fun onViewRecycled(holder: PlaylistHolder) { holder.cancelHold(handler); holder.boundId = RecyclerView.NO_ID }
  }

  companion object {
    private val DIFF = object : DiffUtil.ItemCallback<PlaylistViewportRow>() {
      override fun areItemsTheSame(old: PlaylistViewportRow, next: PlaylistViewportRow) = old.id == next.id
      override fun areContentsTheSame(old: PlaylistViewportRow, next: PlaylistViewportRow) = old == next
    }
  }

  private class PlaylistHolder(root: FrameLayout, val title: TextView, val detail: TextView) : RecyclerView.ViewHolder(root) {
    var boundId: Long = RecyclerView.NO_ID
    var hold: Runnable? = null
    var expired = false
    var holdExpiry = 0L
    var downX = 0f
    var downY = 0f
    fun cancelHold(handler: Handler) { hold?.let(handler::removeCallbacks); hold = null; expired = false }
  }
}
