package expo.modules.wavenative.playlists

import android.os.Looper
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import expo.modules.kotlin.AppContext
import expo.modules.wavenative.menu.NativeMenus
import java.time.Duration
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class PlaylistReferenceMenuTest {
  private val controller = Robolectric.buildActivity(ComponentActivity::class.java).setup()
  private val activity = controller.get()
  private val row = PlaylistReferenceView(activity, mock(AppContext::class.java))
  private val commands = mutableListOf<Map<String, Any>>()

  init {
    activity.setContentView(FrameLayout(activity).apply {
      addView(row, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 160))
    })
    row.commandSink = { commands += it }
    row.timingSink = {}
    // A hold opens a menu only in the focused window, as on a phone.
    controller.windowFocusChanged(true)
    settle()
  }

  private fun settle() = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(40))

  private fun descriptor(revision: Int, vararg actions: Pair<String, String>) = JSONObject()
    .put("scope", "1").put("key", "song:9@1/$revision").put("id", 9).put("title", "Song")
    .put("description", "Song, Artist").put("delay", 110)
    .put("theme", JSONObject().put("surface", -1).put("ink", -16777216).put("danger", -65536))
    .put("plan", JSONObject().put("item", "song:9@1").put("revision", revision).put("title", "Song")
      .put("rows", JSONArray(actions.map { (action, label) ->
        JSONObject().put("action", action).put("label", label)
          .put("destructive", action == "delete").put("enabled", true)
      })))
    .toString()

  @Test fun aHoldOpensTheRowsWholePlanInTheWindowsHostAndRunsTheActionDirectly() {
    row.bind(descriptor(1, "playNext" to "Play Next", "favorite" to "Favorite", "delete" to "Delete"))
    assertTrue(row.performLongClick())
    settle()
    val host = NativeMenus.host(activity)
    assertTrue(host.isShowing)
    assertNull(ShadowDialog.getLatestDialog())
    assertEquals(listOf("playNext", "favorite", "delete"), host.showing!!.rows.map { it.action })
    host.rowFor("favorite")!!.performClick()
    val command = commands.single()
    assertEquals("favorite", command["action"])
    assertEquals("song:9@1", command["item"])
    assertEquals(1.0, command["revision"])
    assertFalse(host.isShowing)
  }

  @Test fun anOpenMenuFollowsItsRowsNewerPlanAndARecycledRowClosesIt() {
    row.bind(descriptor(1, "favorite" to "Favorite"))
    row.performLongClick()
    settle()
    val host = NativeMenus.host(activity)
    row.bind(descriptor(2, "unfavorite" to "Remove from Favorites"))
    assertTrue(host.isShowing)
    assertEquals(2L, host.showing!!.revision)
    settle()
    host.rowFor("unfavorite")!!.performClick()
    assertEquals(2.0, commands.single()["revision"])
    row.performLongClick()
    settle()
    row.bind(null)
    assertFalse(host.isShowing)
  }
}
