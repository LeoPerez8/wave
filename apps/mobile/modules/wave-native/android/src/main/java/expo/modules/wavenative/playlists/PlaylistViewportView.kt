package expo.modules.wavenative.playlists

import android.content.Context
import android.graphics.Color
import android.view.Gravity
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.TextView
import androidx.recyclerview.widget.GridLayoutManager
import androidx.recyclerview.widget.RecyclerView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.events.EventDispatcher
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

  init {
    viewport.layoutManager = GridLayoutManager(context, 1)
    viewport.adapter = adapter
    addView(viewport, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    adapter.onCommand = { id, action ->
      onCommand(mapOf("id" to id.toDouble(), "action" to action, "revision" to revision))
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

  private fun parseRows(json: String): List<PlaylistViewportRow> = runCatching {
    val items = JSONArray(json)
    List(items.length()) { index ->
      val item = items.getJSONObject(index)
      PlaylistViewportRow(item.getLong("id"), item.getString("title"), item.optString("detail"))
    }
  }.getOrDefault(emptyList())

  private class PlaylistAdapter(context: Context) : RecyclerView.Adapter<PlaylistHolder>() {
    private val density = context.resources.displayMetrics.density
    private var rows: List<PlaylistViewportRow> = emptyList()
    var onCommand: ((Long, String) -> Unit)? = null

    init { setHasStableIds(true) }
    fun submit(next: List<PlaylistViewportRow>) {
      rows = next
      notifyDataSetChanged()
    }
    override fun getItemId(position: Int) = rows[position].id
    override fun getItemCount() = rows.size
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
      val row = rows[position]
      holder.title.text = row.title
      holder.detail.text = row.detail
      holder.itemView.contentDescription = listOf(row.title, row.detail).filter(String::isNotBlank).joinToString(", ")
      holder.itemView.setOnClickListener { onCommand?.invoke(row.id, "open") }
      holder.itemView.setOnLongClickListener { onCommand?.invoke(row.id, "hold"); true }
    }
  }

  private class PlaylistHolder(root: FrameLayout, val title: TextView, val detail: TextView) : RecyclerView.ViewHolder(root)
}
