package expo.modules.wavenative

import android.app.Activity
import android.os.Looper
import android.view.View
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityManager
import android.widget.FrameLayout
import expo.modules.kotlin.AppContext
import java.time.Duration
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * A surface's crossing tells screen readers once (#2247). Presenting a surface changes its
 * accessibility (and a tab's visibility), which Android already reports as one window-content
 * change; a second, explicit event per crossing only made each open, close and page turn a burst.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class SurfaceAccessibilityTest {
  private val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
  private val app = mock(AppContext::class.java)
  private val root = FrameLayout(activity)
  private val manager = activity.getSystemService(AccessibilityManager::class.java)

  @Before fun attach() {
    shadowOf(manager).setEnabled(true)
    activity.setContentView(root)
    settle()
  }

  private fun settle() = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))

  private fun surface(drawsHidden: Boolean = false) =
    TabSurface(activity, app).also { surface ->
      surface.drawHidden(drawsHidden)
      surface.addView(View(activity).apply { contentDescription = "song" })
      root.addView(surface, FrameLayout.LayoutParams(400, 800))
      settle()
    }

  /** Window-content changes Android sends to screen readers while [change] runs. */
  private fun windowChanges(change: () -> Unit): Int {
    val before = shadowOf(manager).sentAccessibilityEvents.size
    change()
    settle()
    return shadowOf(manager).sentAccessibilityEvents.drop(before)
      .count { it.eventType == AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED }
  }

  @Test fun openingThePlayerDrawnOutOfSightIsOneChange() {
    val player = surface(drawsHidden = true)
    assertEquals(1, windowChanges { player.present(true) })
    assertEquals(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO, player.importantForAccessibility)
    assertEquals(1, windowChanges { player.present(false) })
    assertEquals(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS, player.importantForAccessibility)
  }

  @Test fun showingATabIsOneChange() {
    val tab = surface()
    assertEquals(1, windowChanges { tab.present(true) })
    assertEquals(View.VISIBLE, tab.visibility)
  }

  @Test fun aPageInSightButNotTheTargetSaysOnlyWhatItsVisibilitySaysUntilItIsActive() {
    val plain = FrameLayout(activity).apply {
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
      visibility = View.INVISIBLE
      addView(View(activity).apply { contentDescription = "song" })
    }
    root.addView(plain, FrameLayout.LayoutParams(400, 800))
    settle()
    val visibilityAlone = windowChanges { plain.visibility = View.VISIBLE }
    val queue = surface()
    queue.activate(false)
    assertEquals(visibilityAlone, windowChanges { queue.present(true) })
    assertEquals(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS, queue.importantForAccessibility)
    assertEquals(1, windowChanges { queue.activate(true) })
  }

  @Test fun theSpringsOtherFramesSayNothing() {
    val player = surface(drawsHidden = true)
    player.present(true)
    settle()
    assertEquals(0, windowChanges { repeat(20) { player.present(true); player.activate(true) } })
  }
}
