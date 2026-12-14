package expo.modules.wavenative.playlists

import android.content.Context
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.recyclerview.widget.GridLayoutManager
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.ListAdapter
import androidx.recyclerview.widget.RecyclerView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import org.json.JSONArray
import org.json.JSONObject

class PlaylistViewportView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onCommand by EventDispatcher()
  private val onTiming by EventDispatcher()
  private val viewport = RecyclerView(context)
  private val model = PlaylistViewportModel()
  private val rows = Rows()
  private var menu: JSONObject? = null

  init {
    viewport.layoutManager = GridLayoutManager(context, 1)
    viewport.adapter = rows
    viewport.itemAnimator = null
    addView(viewport, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
  }

  fun publishRows(json: String?) {
    val items = JSONArray(json ?: "[]")
    val incoming = List(items.length()) { index ->
      val item = items.getJSONObject(index)
      PlaylistViewportRow(item.getLong("id"), item.getString("title"), item.optString("detail"))
    }
    if (!model.publish(incoming)) return
    rows.submitList(model.rows())
  }

  fun setLayout(next: String?) {
    val manager = viewport.layoutManager as GridLayoutManager
    manager.spanCount = if (next == "grid") 2 else 1
  }

  fun bindMenu(json: String) {
    menu = JSONObject(json)
    rows.notifyItemRangeChanged(0, rows.itemCount)
  }

  private inner class Rows : ListAdapter<PlaylistViewportRow, Holder>(DIFF) {
    init { setHasStableIds(true) }
    override fun getItemId(position: Int) = getItem(position).id
    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder {
      val pad = (16 * resources.displayMetrics.density).toInt()
      val root = FrameLayout(parent.context)
      val column = LinearLayout(parent.context).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(pad,pad,pad,pad)
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
      }
      val title = TextView(parent.context).apply { textSize = 16f; maxLines = 2 }
      val detail = TextView(parent.context).apply { textSize = 12f; maxLines = 1 }
      column.addView(title)
      column.addView(detail)
      root.addView(column, LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
      val target = PlaylistReferenceView(parent.context, appContext)
      target.timingSink = { onTiming(it) }
      root.addView(target, LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
      return Holder(root,title,detail,target)
    }
    override fun onBindViewHolder(holder: Holder, position: Int) {
      val row = getItem(position)
      holder.title.text = row.title
      holder.detail.text = row.detail
      val config = menu ?: return
      holder.title.setTextColor(config.getInt("ink"))
      holder.detail.setTextColor(config.getInt("secondary"))
      val scope = config.getString("scope")
      holder.target.commandSink = { event ->
        onCommand(event + mapOf("id" to row.id.toDouble(),"scope" to scope))
      }
      holder.target.bind(JSONObject(config.toString()).apply {
        put("id",row.id)
        put("title",row.title)
        put("description",row.title + ", " + row.detail)
        put("key",scope + "/" + row.id)
      }.toString())
    }
    override fun onViewRecycled(holder: Holder) {
      holder.target.bind(null)
      holder.target.commandSink = null
    }
  }

  companion object {
    private val DIFF = object : DiffUtil.ItemCallback<PlaylistViewportRow>() {
      override fun areItemsTheSame(old: PlaylistViewportRow, next: PlaylistViewportRow) = old.id == next.id
      override fun areContentsTheSame(old: PlaylistViewportRow, next: PlaylistViewportRow) = old == next
    }
  }

  private class Holder(root: FrameLayout, val title: TextView, val detail: TextView, val target: PlaylistReferenceView) : RecyclerView.ViewHolder(root)
}
