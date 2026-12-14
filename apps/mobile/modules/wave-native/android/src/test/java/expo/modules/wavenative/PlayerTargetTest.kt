package expo.modules.wavenative

import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import com.facebook.react.uimanager.TouchTargetHelper
import expo.modules.kotlin.AppContext
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class PlayerTargetTest {
  private val context = RuntimeEnvironment.getApplication()
  private val app = mock(AppContext::class.java)
  private val root = FrameLayout(context).apply { layout(0, 0, 400, 800) }
  private val screen = root.place(FrameLayout(context))
  private val player = root.place(TabSurface(context, app))

  // Fabric lays out each node explicitly. Keep both trees at their full size even
  // when the player is hidden, so a stale hit is observable at the same point.
  private fun <T : View> ViewGroup.place(view: T, x: Int = 0, y: Int = 0, w: Int = 400, h: Int = 800): T {
    addView(view)
    view.id = View.generateViewId()
    view.layout(x, y, x + w, y + h)
    return view
  }

  private fun expectTarget(view: View, x: Float, y: Float) {
    assertEquals(view.id, TouchTargetHelper.findTargetTagForTouch(x, y, root))
  }

  @Test fun libraryTabReceivesTheTapUnderTheClosedPlayer() {
    val library = screen.place(View(context), 100, 700, 100, 100)
    player.place(View(context), 100, 700, 100, 100)
    expectTarget(library, 150f, 750f)
  }

  @Test fun settingsIsReachableThroughEmptyPlayerSpaceOnlyWhenClosed() {
    val settings = screen.place(View(context), 340, 10, 60, 60)
    player.present(true)
    expectTarget(player, 375f, 40f)
    player.present(false)
    expectTarget(settings, 375f, 40f)
  }

  // The closed player stays drawn out of sight (#2237), so its first open doesn't record and
  // upload the whole player on the tap. Drawn or not, a closed player takes no touch.
  @Test fun aClosedPlayerDrawnOutOfSightStillLetsTapsThrough() {
    player.drawHidden(true)
    player.present(false)
    assertEquals(View.VISIBLE, player.visibility)
    val library = screen.place(View(context), 100, 700, 100, 100)
    val settings = screen.place(View(context), 340, 10, 60, 60)
    player.place(View(context), 100, 700, 100, 100)
    expectTarget(library, 150f, 750f)
    expectTarget(settings, 375f, 40f)
    player.present(true)
    expectTarget(player, 375f, 40f)
    player.present(false)
    assertEquals(View.VISIBLE, player.visibility)
    expectTarget(settings, 375f, 40f)
  }

  @Test fun aClosedPlayerDrawnOutOfSightSendsTheSongItsGestures() {
    player.drawHidden(true)
    player.present(false)
    val song = screen.place(View(context), 0, 160, 400, 70)
    val cover = player.place(View(context))
    val received = mutableListOf<Int>()
    for (target in listOf(song, cover)) {
      target.setOnTouchListener { view, event ->
        if (event.actionMasked == MotionEvent.ACTION_DOWN) received.add(view.id)
        true
      }
    }
    val start = SystemClock.uptimeMillis()
    for ((action, time) in listOf(MotionEvent.ACTION_DOWN to start, MotionEvent.ACTION_UP to start + 45)) {
      val event = MotionEvent.obtain(start, time, action, 200f, 190f, 0)
      try {
        root.dispatchTouchEvent(event)
      } finally {
        event.recycle()
      }
    }
    assertEquals(listOf(song.id), received)
    expectTarget(song, 200f, 190f)
  }

  @Test fun tabsStillStopDrawingWhileHidden() {
    val tab = root.place(TabSurface(context, app))
    tab.present(false)
    assertEquals(View.INVISIBLE, tab.visibility)
    tab.present(true)
    assertEquals(View.VISIBLE, tab.visibility)
  }

  @Test fun anOverlappingQueueCannotStealTheActivePageTouchDuringASwipe() {
    player.present(true)
    val controls = player.place(TabSurface(context, app))
    val play = controls.place(View(context))
    val queue = player.place(TabSurface(context, app))
    val queuedSong = queue.place(View(context))

    controls.present(true)
    queue.activate(false)
    queue.present(true)
    expectTarget(play, 160f, 400f)

    controls.activate(false)
    queue.activate(true)
    expectTarget(queuedSong, 160f, 400f)

    controls.activate(true)
    queue.activate(false)
    expectTarget(play, 160f, 400f)
    queue.present(false)
    queue.activate(true)
    expectTarget(play, 160f, 400f)
  }

  @Test fun songAndPlayerReceiveTheSameGesturesInAndroidAndReactNativeAcrossReopens() {
    val song = screen.place(View(context), 0, 160, 400, 70)
    val cover = player.place(View(context))
    val received = mutableListOf<Int>()
    for (target in listOf(song, cover)) {
      target.setOnTouchListener { view, event ->
        if (event.actionMasked == MotionEvent.ACTION_DOWN) received.add(view.id)
        true
      }
    }

    fun gesture(target: View, duration: Long) {
      val start = SystemClock.uptimeMillis()
      val reactTarget = TouchTargetHelper.findTargetTagForTouch(200f, 190f, root)
      received.clear()
      for ((action, time) in listOf(MotionEvent.ACTION_DOWN to start, MotionEvent.ACTION_UP to start + duration)) {
        val event = MotionEvent.obtain(start, time, action, 200f, 190f, 0)
        try {
          root.dispatchTouchEvent(event)
        } finally {
          event.recycle()
        }
      }
      assertEquals(listOf(target.id), received)
      assertEquals(target.id, reactTarget)
    }

    gesture(song, 45)
    player.present(true)
    gesture(cover, 45)
    player.activate(false)
    gesture(song, 700)
    player.present(false)
    player.activate(true)
    gesture(song, 45)
    player.present(true)
    gesture(cover, 45)
  }
}
