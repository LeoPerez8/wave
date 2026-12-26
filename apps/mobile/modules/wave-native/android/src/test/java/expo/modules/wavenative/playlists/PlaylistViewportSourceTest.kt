package expo.modules.wavenative.playlists

import android.content.Context
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import java.time.Duration
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE, qualifiers = "w360dp-h640dp")
class PlaylistViewportSourceTest {
  private val controller = Robolectric.buildActivity(ComponentActivity::class.java).setup()
  private val activity = controller.get()
  private val timings = mutableListOf<Map<String, Any>>()
  private val covers = object : PlaylistCovers {
    override fun create(context: Context) = View(context)
    override fun bind(view: View, uri: String?, size: Int) = Unit
  }
  private val events = object : PlaylistViewportEvents {
    override fun command(event: Map<String, Any>) = Unit
    override fun timing(event: Map<String, Any>) { timings += event }
    override fun anchor(anchor: PlaylistAnchor) = Unit
    override fun offset(pixels: Int) = Unit
    override fun scrollState(state: String) = Unit
    override fun needMenus(first: Int, last: Int) = Unit
    override fun menuOpened(id: Long) = Unit
  }
  /** The worker's runs happen at once; what they post waits here until [deliver]. */
  private val posted = ArrayDeque<Runnable>()

  private fun source() = PlaylistViewportSource({ posted += it }, { it.run() })

  private fun deliver() {
    while (posted.isNotEmpty()) posted.removeFirst().run()
    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(40))
  }

  private fun host() = PlaylistViewportHost(activity, covers, events).also { host ->
    activity.setContentView(FrameLayout(activity).apply {
      addView(host, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    })
  }

  private fun row(id: Long) = PlaylistViewportRow(id, "Song $id", "Artist")

  private fun update(revision: Long, vararg ids: Long) =
    PlaylistViewportUpdate(revision, ids, ids.map(::row), PlaylistViewportMode(scope = "s$revision"))

  @Test fun aDeltaInFlightWhenANewHostAttachesIsDroppedAgainstTheNewerBaseItTook() {
    val source = source()
    val first = host()
    source.attach(first)
    source.publish(update(1, 1, 2))
    deliver()
    // The worker applies revision 2 and posts it; the list is shown anew before it lands.
    source.publish(update(2, 1, 2, 3))
    val second = host()
    source.attach(second)
    assertEquals(2L, second.state.revision)
    val adapter = second.list.adapter!!
    deliver()
    assertEquals(2L, second.state.revision)
    assertEquals(listOf(1L, 2L, 3L), second.state.rows.map { it.id })
    assertEquals(3, adapter.itemCount)
  }

  @Test fun aHostShowsAnotherSourceWhateverItsRevisions() {
    val older = source()
    val newer = source()
    val host = host()
    older.attach(host)
    for (revision in 1L..5L) older.publish(update(revision, revision))
    deliver()
    assertEquals(5L, host.state.revision)
    older.detach(host)
    newer.publish(update(1, 40, 41))
    deliver()
    newer.attach(host)
    deliver()
    assertEquals(listOf(40L, 41L), host.state.rows.map { it.id })
    assertEquals(2, host.list.adapter!!.itemCount)
  }

  @Test fun aDeltaNotFromTheShownBaseIsRebasedWhenNewerAndDroppedWhenOlder() {
    val model = PlaylistViewportModel()
    val host = host()
    val one = model.apply(update(1, 1, 2))!!
    val two = model.apply(update(2, 1, 2, 3))!!
    val three = model.apply(update(3, 3, 2, 1))!!
    host.apply(one)
    // Revision 2 never reached this list: 3 is diffed from 2, so the list takes it whole.
    host.apply(three)
    assertEquals(listOf(3L, 2L, 1L), host.state.rows.map { it.id })
    assertEquals(3, host.list.adapter!!.itemCount)
    host.apply(two)
    assertEquals(3L, host.state.revision)
  }

  @Test fun aPublishReportsItsCostOnEachSide() {
    val source = source()
    val host = host()
    source.attach(host)
    source.publish(update(1, 1, 2), decodeMs = 1.5)
    deliver()
    val publish = timings.single { it.containsKey("publish") }
    assertEquals(1.0, publish["publish"])
    assertEquals(1.5, publish["decodeMs"])
    assertTrue(publish["diffMs"] as Double >= 0.0)
    assertTrue(publish["applyMs"] as Double >= 0.0)
    assertEquals(2.0, publish["rows"])
  }

  @Test fun aContextsSourcesGoWithItAndAnotherContextKeepsItsOwn() {
    val reloaded = Any()
    val kept = Any()
    val host = host()
    val gone = PlaylistViewportSources.of(reloaded, "playlist-viewport-1")
    assertSame(gone, PlaylistViewportSources.of(reloaded, "playlist-viewport-1"))
    val other = PlaylistViewportSources.of(kept, "playlist-viewport-1")
    assertNotSame(gone, other)
    gone.attach(host)
    // A JS reload: its React context goes without JS releasing anything.
    PlaylistViewportSources.close(reloaded)
    assertEquals(0, PlaylistViewportSources.count(reloaded))
    assertEquals(1, PlaylistViewportSources.count(kept))
    assertNotSame(gone, PlaylistViewportSources.of(reloaded, "playlist-viewport-1"))
    // The closed source reaches no list any more.
    gone.publish(PlaylistViewportUpdate(9, longArrayOf(1), listOf(row(1))))
    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(200))
    assertEquals(0L, host.state.revision)
    PlaylistViewportSources.close(reloaded)
    PlaylistViewportSources.close(kept)
  }
}
