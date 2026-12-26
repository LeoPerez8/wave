package expo.modules.wavenative.playlists

import android.content.Context
import android.net.Uri
import android.view.View
import com.facebook.drawee.backends.pipeline.Fresco
import com.facebook.drawee.view.SimpleDraweeView
import com.facebook.imagepipeline.common.ResizeOptions
import com.facebook.imagepipeline.request.ImageRequestBuilder
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

/**
 * The React face of [PlaylistViewportHost] (#2252). Its rows come from the source named by
 * [setSource], published through `publishPlaylistViewport` off the UI thread: no row data is a
 * prop. Its React children are the list's head (first) and foot (second), carried as cells of
 * the one RecyclerView, so nothing scrolls inside anything.
 */
class PlaylistViewportView(context: Context, appContext: AppContext) : ExpoView(context, appContext), PlaylistViewportEvents {
  override val shouldUseAndroidLayout = true
  private val onCommand by EventDispatcher()
  private val onTiming by EventDispatcher()
  private val onAnchor by EventDispatcher()
  private val onOffset by EventDispatcher()
  private val onScrollState by EventDispatcher()
  private val onNeedMenus by EventDispatcher()
  private val onMenuOpen by EventDispatcher()
  val host = PlaylistViewportHost(context, FrescoCovers, this)
  private val slots = arrayOfNulls<View>(2)
  private var source: PlaylistViewportSource? = null

  init {
    addView(host, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
  }

  fun setSource(key: String?) {
    source?.detach(host)
    source = key?.let { PlaylistViewportSources.of(appContext, it) }?.also { it.attach(host) }
  }

  // React's children: the head, then the foot.
  fun addSlot(child: View, index: Int) {
    val at = index.coerceIn(0, 1)
    slots[at] = child
    host.setSlot(at, child)
  }

  fun slotCount() = slots.count { it != null }

  fun slotAt(index: Int): View? = slots.filterNotNull().getOrNull(index)

  fun removeSlot(child: View) {
    val at = slots.indexOfFirst { it === child }
    if (at < 0) return
    slots[at] = null
    host.setSlot(at, null)
  }

  fun removeSlotAt(index: Int) = slotAt(index)?.let(::removeSlot)

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    source?.detach(host)
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    source?.attach(host)
  }

  override fun command(event: Map<String, Any>) = onCommand(event)
  var timed = false
  override fun timing(event: Map<String, Any>) {
    if (timed) onTiming(event)
  }
  override fun anchor(anchor: PlaylistAnchor) = onAnchor(mapOf("anchorId" to anchor.id.toDouble(), "offset" to anchor.offset))
  override fun offset(pixels: Int) = onOffset(mapOf("offset" to pixels / resources.displayMetrics.density))
  override fun scrollState(state: String) = onScrollState(mapOf("state" to state))
  override fun needMenus(first: Int, last: Int) = onNeedMenus(mapOf("first" to first, "last" to last, "scope" to host.state.mode.scope))
  override fun menuOpened(id: Long) = onMenuOpen(mapOf("id" to id.toDouble()))
}

/**
 * Covers through Fresco, sized to the cell: the host calls it only when a row's cover or size
 * changed, so a tick or a star never builds a controller again.
 */
object FrescoCovers : PlaylistCovers {
  override fun create(context: Context): View = SimpleDraweeView(context)

  override fun bind(view: View, uri: String?, size: Int) {
    val drawee = view as SimpleDraweeView
    if (uri == null) {
      drawee.controller = null
      return
    }
    val request = ImageRequestBuilder.newBuilderWithSource(Uri.parse(uri))
      .apply { if (size > 0) resizeOptions = ResizeOptions(size, size) }
      .build()
    drawee.controller = Fresco.newDraweeControllerBuilder()
      .setOldController(drawee.controller)
      .setImageRequest(request)
      .build()
  }
}
