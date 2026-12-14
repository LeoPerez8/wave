package expo.modules.wavenative.playlists

import android.content.Context
import android.view.Gravity
import android.view.DragEvent
import android.view.MotionEvent
import com.facebook.drawee.view.SimpleDraweeView
import expo.modules.wavenative.artwork.ArtworkUris
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.recyclerview.widget.GridLayoutManager
import androidx.recyclerview.widget.RecyclerView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import org.json.JSONArray
import org.json.JSONObject

class PlaylistViewportView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true
  private val onCommand by EventDispatcher()
  private val onRange by EventDispatcher()
  private var start = 0
  private var total = 0
  private var revision = ""
  private var requested = -1
  private val onTiming by EventDispatcher()
  private val viewport = RecyclerView(context)
  private val model = PlaylistViewportModel()
  private val rows = Rows()
  private var menu: JSONObject? = null
  private var menuSignature = ""
  private var anchor: Pair<Long,Int>? = null
  private var finding = false
  private var checked: Set<Long>? = null

  init {
    viewport.layoutManager = GridLayoutManager(context, 1)
    viewport.isNestedScrollingEnabled = true
    viewport.adapter = rows
    viewport.setOnDragListener { _, event -> routeDrag(event) }
    viewport.itemAnimator = null
    viewport.addOnScrollListener(object : RecyclerView.OnScrollListener() {
      override fun onScrollStateChanged(recyclerView: RecyclerView, newState: Int) {
        if (newState == RecyclerView.SCROLL_STATE_IDLE) savePosition()
      }

      override fun onScrolled(recyclerView: RecyclerView, dx: Int, dy: Int) {
        requestVisibleRows()
      }
    })
    addView(viewport, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
  }

  private fun savePosition() {
    if (finding || menu?.optString("scope") != revision) return
    val manager = viewport.layoutManager as GridLayoutManager
    val first = manager.findFirstVisibleItemPosition()
    val child = manager.findViewByPosition(first) ?: return
    val id = (viewport.getChildViewHolder(child) as Holder).bound
    if (id < 0 || model.rows().getOrNull(first - start)?.id != id) return
    onRange(mapOf("scope" to revision, "first" to first, "anchorId" to id.toDouble(), "offset" to child.top))
  }

  private fun requestVisibleRows() {
    val manager = viewport.layoutManager as GridLayoutManager
    val first = manager.findFirstVisibleItemPosition()
    val last = manager.findLastVisibleItemPosition()
    val range = model.range(first,last,total)
    if (range.isEmpty() || range.first >= start && range.last < start + model.rows().size) return
    if (requested >= 0 && kotlin.math.abs(first-requested) < 16) return
    requested = first
    onRange(mapOf("scope" to revision,"first" to first))
  }

  private class Move(val scope: String, val id: Long, val from: Int)
  private var moving: Move? = null
  private var scrollBy = 0
  private val scrollAtEdge = object : Runnable {
    override fun run() {
      if (moving == null || scrollBy == 0 || !isAttachedToWindow) return
      viewport.scrollBy(0, scrollBy)
      viewport.postOnAnimation(this)
    }
  }

  private fun stopScroll() {
    viewport.removeCallbacks(scrollAtEdge)
    scrollBy = 0
  }

  override fun onDetachedFromWindow() {
    savePosition()
    moving = null
    stopScroll()
    super.onDetachedFromWindow()
  }

  private fun canMove() = !finding && checked == null && menu?.optBoolean("reorderable") == true &&
    menu?.optString("scope") == revision

  private fun routeDrag(event: DragEvent): Boolean {
    val move = moving ?: return false
    if (event.localState !== move) return false
    if (event.action == DragEvent.ACTION_DRAG_ENDED || move.scope != revision || !canMove()) {
      stopScroll()
      moving = null
      return false
    }
    when (event.action) {
      DragEvent.ACTION_DRAG_EXITED -> stopScroll()
      DragEvent.ACTION_DRAG_LOCATION -> {
        val edge = (48 * resources.displayMetrics.density).toInt()
        val speed = when {
          event.y < edge -> -edge / 5
          event.y > viewport.height - edge -> edge / 5
          else -> 0
        }
        if (speed != scrollBy) {
          stopScroll()
          scrollBy = speed
          if (speed != 0) viewport.postOnAnimation(scrollAtEdge)
        }
      }
      DragEvent.ACTION_DROP -> {
        stopScroll()
        moving = null
        val child = viewport.findChildViewUnder(event.x,event.y) ?: return false
        val holder = viewport.getChildViewHolder(child) as Holder
        val to = holder.bindingAdapterPosition
        if (to == move.from || to < 0 || holder.bound < 0 || model.rows().getOrNull(to-start)?.id != holder.bound) return false
        onCommand(mapOf("action" to "move", "scope" to revision, "id" to move.id.toDouble(),
          "targetId" to holder.bound.toDouble(), "from" to move.from, "to" to to,
          "gesture" to PlaylistReferenceView.nextGesture().toDouble(), "atMs" to System.nanoTime() / 1e6))
      }
    }
    return true
  }

  fun publishRows(json: String?) {
    if (json == null) return
    val page = JSONObject(json)
    val items = page.getJSONArray("items")
    val nextStart = page.getInt("start")
    val nextTotal = page.getInt("total")
    val nextRevision = page.getString("scope")
    if (nextStart < 0 || nextStart + items.length() > nextTotal || items.length() > 128) return
    val incoming = List(items.length()) { index ->
      val item = items.getJSONObject(index)
      val paths = item.optJSONArray("covers") ?: JSONArray()
      fun swipe(side: String) = item.optJSONObject(side)?.let {
        PlaylistSwipeAction(it.getString("action"), it.getString("label"), it.getString("accessibilityLabel"))
      }
      PlaylistViewportRow(item.getLong("id"), item.getString("title"), item.optString("detail"),
        List(minOf(4,paths.length())) { paths.getString(it) },
        description = item.optString("description", item.getString("title") + ", " + item.optString("detail")),
        trailing = item.optString("trailing"),
        playing = item.optBoolean("playing"),
        starred = item.optBoolean("starred"),
        downloaded = item.optBoolean("downloaded"),
        explicit = item.optBoolean("explicit"),
        dimmed = item.optBoolean("dimmed"),
        left = swipe("left"), right = swipe("right"),
        checkable = item.optBoolean("checkable", true),
        progress = if (item.isNull("progress")) null else (item.getDouble("progress") * 100).toInt())
    }
    val oldStart = start
    val previous = model.rows()
    val oldEnd = start + previous.size
    val replaced = total != nextTotal || nextRevision != revision
    if (!model.publish(incoming)) return
    if (revision.isEmpty()) page.optJSONObject("restore")?.let {
      val id = it.getLong("anchorId")
      if (incoming.getOrNull(it.getInt("first") - nextStart)?.id == id)
        anchor = id to it.getInt("offset")
    }
    requested = -1
    start = nextStart
    total = nextTotal
    revision = nextRevision
    if (replaced) rows.notifyDataSetChanged()
    else {
      // Leave overlapping controls intact unless their artwork or labels changed.
      val end = start + incoming.size
      for (position in maxOf(start,oldStart) until minOf(end,oldEnd)) {
        if (previous[position-oldStart] != incoming[position-start]) rows.notifyItemChanged(position)
      }
      if (oldStart < start) rows.notifyItemRangeChanged(oldStart,minOf(start,oldEnd)-oldStart)
      if (oldEnd > end) rows.notifyItemRangeChanged(maxOf(end,oldStart),oldEnd-maxOf(end,oldStart))
      if (start < oldStart) rows.notifyItemRangeChanged(start,minOf(oldStart,end)-start)
      if (end > oldEnd) rows.notifyItemRangeChanged(maxOf(start,oldEnd),end-maxOf(start,oldEnd))
    }
    restore()
    // A reversal can put the viewport back inside the previous page before JS replies.
    // RecyclerView does not guarantee an onScrolled callback when only the binding changed.
    viewport.postOnAnimation { if (viewport.isAttachedToWindow) requestVisibleRows() }
  }

  private fun restore() {
    if (menu?.optString("scope") != revision || finding) return
    val (id,offset) = anchor ?: return
    val position = model.rows().indexOfFirst { it.id == id }
    if (position >= 0) (viewport.layoutManager as GridLayoutManager).scrollToPositionWithOffset(start+position,offset)
    anchor = null
  }

  fun setLayout(next: String?) {
    val manager = viewport.layoutManager as GridLayoutManager
    manager.spanCount = if (next == "grid") 2 else 1
  }

  fun bindMenu(json: String) {
    val next = JSONObject(json)
    if (menu != null && menu?.optString("scope")?.substringBefore("/") != next.optString("scope").substringBefore("/")) anchor = null
    val searching = next.getBoolean("finding")
    if (searching && !finding) {
      val first = viewport.getChildAt(0)
      if (first != null) anchor = (viewport.getChildViewHolder(first) as Holder).bound to first.top
    }
    if (searching && (!finding || next.optString("query") != menu?.optString("query"))) {
      viewport.stopScroll()
      (viewport.layoutManager as GridLayoutManager).scrollToPositionWithOffset(0, 0)
    }
    val previous = checked
    checked = next.optJSONArray("checked")?.let { ids ->
      (0 until ids.length()).mapTo(HashSet()) { ids.getLong(it) }
    }
    next.remove("checked")
    next.put("selecting", checked != null)
    val signature = next.toString()
    val onlyChecks = previous != null && checked != null && menuSignature == signature
    menuSignature = signature
    finding = searching
    menu = next
    if (onlyChecks) {
      for (index in 0 until viewport.childCount) {
        val holder = viewport.getChildViewHolder(viewport.getChildAt(index)) as Holder
        updateCheck(holder)
      }
      return
    }
    rows.notifyItemRangeChanged(0, rows.itemCount)
    restore()
  }

  private fun updateCheck(holder: Holder) {
    holder.check.visibility = if (checked != null && holder.checkable) View.VISIBLE else View.GONE
    holder.check.isChecked = holder.checkable && checked?.contains(holder.bound) == true
    holder.target.isSelected = if (checked == null) holder.playing else holder.check.isChecked
  }

  private inner class Rows : RecyclerView.Adapter<Holder>() {
    override fun getItemCount() = total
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
      val reveal = TextView(context).apply {
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        setPadding(pad, 0, pad, 0)
        visibility = View.GONE
      }
      root.addView(reveal, LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
      root.addView(body, LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
      val target = PlaylistReferenceView(parent.context, appContext)
      target.timingSink = { onTiming(it) }
      root.addView(target, LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
      val check = android.widget.CheckBox(context).apply {
        isClickable = false
        isFocusable = false
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
      }
      root.addView(check, FrameLayout.LayoutParams(pad*3,pad*3,Gravity.END or Gravity.CENTER_VERTICAL))
      val grip = android.widget.ImageView(context).apply {
        setImageResource(android.R.drawable.ic_menu_sort_by_size)
        setPadding(pad/2,pad/2,pad/2,pad/2)
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
      }
      root.addView(grip, FrameLayout.LayoutParams(pad*3,pad*3,Gravity.END or Gravity.CENTER_VERTICAL))
      val marks = TextView(context).apply {
        textSize = 12f
        gravity = Gravity.END
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
      }
      val progress = android.widget.ProgressBar(context, null, android.R.attr.progressBarStyleHorizontal).apply {
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
      }
      root.addView(progress, FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, pad / 4, Gravity.BOTTOM))
      val holder = Holder(root,title,detail,target,body,cover,check,grip,marks,progress)
      target.onSlide = { distance, action, armed ->
        body.translationX = distance
        grip.translationX = distance
        reveal.visibility = if (action == null) View.GONE else View.VISIBLE
        if (action != null) {
          reveal.text = action.label
          reveal.gravity = Gravity.CENTER_VERTICAL or (if (distance < 0) Gravity.RIGHT else Gravity.LEFT)
          menu?.let { reveal.setTextColor(it.getInt(if (action.action == "removeFromPlaylist") "danger" else "highlight")) }
          reveal.alpha = if (armed) 1f else 0.65f
          reveal.clipBounds = if (distance < 0)
            android.graphics.Rect(root.width + distance.toInt(), 0, root.width, root.height)
          else android.graphics.Rect(0, 0, distance.toInt(), root.height)
        }
      }
      column.layoutParams = LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f)
      body.addView(marks)
      grip.setOnTouchListener { _, event ->
        val from = holder.bindingAdapterPosition
        if (event.actionMasked == MotionEvent.ACTION_DOWN && from >= 0 && canMove() &&
            model.rows().getOrNull(from-start)?.id == holder.bound) {
          val move = Move(revision,holder.bound,from)
          moving = move
          if (!root.startDragAndDrop(null,View.DragShadowBuilder(root),move,0)) moving = null
        }
        true
      }
      return holder
    }
    override fun onBindViewHolder(holder: Holder, position: Int) {
      val row = model.rows().getOrNull(position - start)
      if (row == null || menu?.optString("scope") != revision) {
        holder.targetRow = null
        holder.bound = -1
        holder.itemView.visibility = View.INVISIBLE
        holder.itemView.minimumHeight = (72*resources.displayMetrics.density).toInt()
        holder.target.bind(null)
        holder.cover.controller = null
        return
      }
      holder.bound = row.id
      holder.checkable = row.checkable
      holder.playing = row.playing
      updateCheck(holder)
      holder.body.setPaddingRelative(0,0,if (checked == null && !canMove()) 0 else (48*resources.displayMetrics.density).toInt(),0)
      holder.itemView.visibility = View.VISIBLE
      val grid = (viewport.layoutManager as GridLayoutManager).spanCount > 1
      val size = if (grid) (viewport.width / 2).coerceAtLeast(1) else (40 * resources.displayMetrics.density).toInt()
      holder.body.orientation = if (grid) LinearLayout.VERTICAL else LinearLayout.HORIZONTAL
      holder.title.maxLines = if (grid) 2 else 1
      holder.title.ellipsize = android.text.TextUtils.TruncateAt.END
      holder.detail.ellipsize = android.text.TextUtils.TruncateAt.END
      holder.body.getChildAt(1).layoutParams = if (grid)
        LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
      else LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f)
      holder.cover.layoutParams = LinearLayout.LayoutParams(size, size)
      val authority = ArtworkUris.authority(context.packageName)
      val hash = row.covers.singleOrNull()?.let(ArtworkUris::hashOf)
      val uri = if (hash != null) "content://$authority/thumbnail/$hash"
        else ArtworkUris.forCovers(authority, row.covers.map { listOf(it) })
      holder.cover.setImageURI(uri)
      holder.title.text = row.title
      holder.detail.text = row.detail
      val config = menu ?: return
      holder.grip.visibility = if (canMove()) View.VISIBLE else View.GONE
      holder.grip.setColorFilter(config.getInt("secondary"))
      holder.body.alpha = if (row.dimmed) 0.45f else 1f
      holder.marks.text = buildString {
        append(row.trailing)
        val flags = listOfNotNull(
          if (row.playing) "\u25B6" else null, if (row.starred) "\u2605" else null,
          if (row.downloaded) "\u2193" else null, if (row.explicit) "\uD83C\uDD74" else null
        )
        if (flags.isNotEmpty()) {
          if (isNotEmpty()) append('\n')
          append(flags.joinToString(" "))
        }
      }
      holder.marks.visibility = if (holder.marks.text.isEmpty()) View.GONE else View.VISIBLE
      holder.marks.setTextColor(config.getInt("secondary"))
      holder.progress.visibility = if (row.progress == null) View.GONE else View.VISIBLE
      holder.progress.progress = row.progress ?: 0
      holder.title.setTextColor(config.getInt(if (row.playing) "highlight" else "ink"))
      holder.detail.setTextColor(config.getInt("secondary"))
      val scope = config.getString("scope")
      val signature = menuSignature
      if (holder.targetRow?.sameTarget(row) == true && holder.positionAtBind == position &&
          holder.config == signature) {
        holder.target.contentDescription = row.description
        return
      }
      holder.targetRow = row
      holder.positionAtBind = position
      holder.config = signature
      holder.target.commandSink = { event ->
        if (holder.target.isEnabled && scope == revision && signature == menuSignature &&
          holder.bindingAdapterPosition == position && holder.bound == row.id &&
          model.rows().getOrNull(position - start)?.sameTarget(row) == true) {
          onCommand(event + mapOf("id" to row.id.toDouble(), "scope" to scope))
        }
      }
      holder.target.bind(JSONObject(signature).apply {
        val actions = getJSONObject("actions")
        if (!row.checkable) actions.remove("select")
        if (!finding && config.optBoolean("reorderable")) {
          if (position > 0) actions.put("moveUp",config.getString("moveUp"))
          if (position < itemCount - 1) actions.put("moveDown",config.getString("moveDown"))
        }
        put("enabled", row.enabled(checked != null))
        put("id",row.id)
        put("title",row.title)
        put("description",row.description)
        put("key",scope + "/" + row.id)
      }.toString(), row.left, row.right)
    }
    override fun onViewAttachedToWindow(holder: Holder) {
      updateCheck(holder)
    }
    override fun onViewRecycled(holder: Holder) {
      holder.cover.controller = null
      holder.target.bind(null)
      holder.targetRow = null
      holder.target.commandSink = null
    }
  }

  private class Holder(root: FrameLayout, val title: TextView, val detail: TextView, val target: PlaylistReferenceView, val body: LinearLayout, val cover: SimpleDraweeView, val check: android.widget.CheckBox, val grip: android.widget.ImageView,
    val marks: TextView, val progress: android.widget.ProgressBar) : RecyclerView.ViewHolder(root) {
    var targetRow: PlaylistViewportRow? = null
    var config = ""
    var positionAtBind = -1
    var bound = -1L
    var playing = false
    var checkable = true
  }
}
