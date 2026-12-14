package expo.modules.wavenative.playlists

import android.content.Context
import android.view.Gravity
import com.facebook.drawee.view.SimpleDraweeView
import expo.modules.wavenative.artwork.ArtworkUris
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
  private var anchor: Pair<Long,Int>? = null
  private var finding = false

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
      val paths = item.optJSONArray("covers") ?: JSONArray()
      PlaylistViewportRow(item.getLong("id"), item.getString("title"), item.optString("detail"),
        List(minOf(4,paths.length())) { paths.getString(it) })
    }
    if (!model.publish(incoming)) return
    rows.submitList(model.rows()) {
      val manager = viewport.layoutManager as GridLayoutManager
      if (finding) manager.scrollToPositionWithOffset(0,0)
      else anchor?.let { (id,offset) ->
        val position = rows.currentList.indexOfFirst { it.id == id }
        if (position >= 0) manager.scrollToPositionWithOffset(position,offset)
        anchor = null
      }
    }
  }

  fun setLayout(next: String?) {
    val manager = viewport.layoutManager as GridLayoutManager
    manager.spanCount = if (next == "grid") 2 else 1
  }

  fun bindMenu(json: String) {
    val next = JSONObject(json)
    if (menu?.optString("scope") != next.optString("scope")) anchor = null
    val searching = next.getBoolean("finding")
    if (searching && !finding) {
      val first = viewport.getChildAt(0)
      if (first != null) anchor = viewport.getChildItemId(first) to first.top
    }
    finding = searching
    menu = next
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
      val cover = SimpleDraweeView(parent.context)
      cover.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
      val body = LinearLayout(parent.context).apply {
        gravity = Gravity.CENTER_VERTICAL
        addView(cover)
        addView(column,LayoutParams.MATCH_PARENT,LayoutParams.WRAP_CONTENT)
      }
      root.addView(body, LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
      val target = PlaylistReferenceView(parent.context, appContext)
      target.timingSink = { onTiming(it) }
      root.addView(target, LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
      return Holder(root,title,detail,target,body,cover)
    }
    override fun onBindViewHolder(holder: Holder, position: Int) {
      val row = getItem(position)
      val grid = (viewport.layoutManager as GridLayoutManager).spanCount > 1
      val size = if (grid) (viewport.width / 2).coerceAtLeast(1) else (40 * resources.displayMetrics.density).toInt()
      holder.body.orientation = if (grid) LinearLayout.VERTICAL else LinearLayout.HORIZONTAL
      holder.cover.layoutParams = LinearLayout.LayoutParams(size, size)
      val authority = ArtworkUris.authority(context.packageName)
      val hash = row.covers.singleOrNull()?.let(ArtworkUris::hashOf)
      val uri = if (hash != null) "content://$authority/thumbnail/$hash"
        else ArtworkUris.forCovers(authority, row.covers.map { listOf(it) })
      holder.cover.setImageURI(uri)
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
        val actions = getJSONObject("actions")
        if (!finding && config.optBoolean("reorderable")) {
          if (position > 0) actions.put("moveUp",config.getString("moveUp"))
          if (position < itemCount - 1) actions.put("moveDown",config.getString("moveDown"))
        }
        put("id",row.id)
        put("title",row.title)
        put("description",row.title + ", " + row.detail)
        put("key",scope + "/" + row.id)
      }.toString())
    }
    override fun onViewRecycled(holder: Holder) {
      holder.cover.controller = null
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

  private class Holder(root: FrameLayout, val title: TextView, val detail: TextView, val target: PlaylistReferenceView, val body: LinearLayout, val cover: SimpleDraweeView) : RecyclerView.ViewHolder(root)
}
