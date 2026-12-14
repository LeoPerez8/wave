package expo.modules.wavenative

import android.view.View
import com.facebook.react.uimanager.PointerEvents
import com.facebook.react.uimanager.ReactPointerEventsView
import org.junit.Assert.assertEquals
import org.junit.Test
import org.mockito.Mockito.CALLS_REAL_METHODS
import org.mockito.Mockito.doReturn
import org.mockito.Mockito.mock

class TabSurfaceTest {
  // TouchTargetHelper treats views without ReactPointerEventsView as AUTO.
  private fun hitPolicy(view: View) =
    (view as? ReactPointerEventsView)?.pointerEvents ?: PointerEvents.AUTO

  private fun surface(visibility: Int, active: Boolean): TabSurface {
    // Android's JVM stubs don't store visibility. Stub only that platform read.
    val view = mock(TabSurface::class.java, CALLS_REAL_METHODS)
    doReturn(visibility).`when`(view).visibility
    view.activate(active)
    return view
  }

  @Test fun closedPlayerExcludesItsWholeTreeEvenBeforeDeactivation() {
    val player = surface(View.INVISIBLE, true)
    assertEquals(PointerEvents.NONE, hitPolicy(player))
    player.activate(false)
    assertEquals(PointerEvents.NONE, hitPolicy(player))
  }

  @Test fun visiblePagesOnlyReceiveTouchesWhileActive() {
    val page = surface(View.VISIBLE, false)
    assertEquals(PointerEvents.NONE, hitPolicy(page))
    page.activate(true)
    assertEquals(PointerEvents.AUTO, hitPolicy(page))
    page.activate(false)
    assertEquals(PointerEvents.NONE, hitPolicy(page))
  }
}
