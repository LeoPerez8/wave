package expo.modules.wavenative

import android.view.View
import com.facebook.react.uimanager.PointerEvents
import expo.modules.kotlin.AppContext
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/**
 * Fabric's layout pass writes each view's visibility from its `display` style
 * (`SurfaceMountingManager.updateLayout`): VISIBLE on every insert, and whenever the layout
 * changes and the style isn't `display: none`. A tab surface is drawn only while presented.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class TabSurfacePresentationTest {
  private val context = RuntimeEnvironment.getApplication()
  private val surface = TabSurface(context, mock(AppContext::class.java))

  // What `updateLayout` does for a view whose `display` is [shown] (not `none`).
  private fun fabricLaysOut(shown: Boolean) {
    surface.visibility = if (shown) View.VISIBLE else View.INVISIBLE
  }

  private fun assertHidden() {
    assertEquals(View.INVISIBLE, surface.visibility)
    assertEquals(PointerEvents.NONE, surface.pointerEvents)
    assertEquals(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS, surface.importantForAccessibility)
  }

  private fun assertShown() {
    assertEquals(View.VISIBLE, surface.visibility)
    assertEquals(PointerEvents.AUTO, surface.pointerEvents)
  }

  // #2346: Library tapped and Home tapped before JS mounts Library's page. Its first props
  // already say hidden, so the UI thread never sends `presented` again; the insert that follows
  // must not leave the page drawn and touchable over Home.
  @Test fun aTabMountedAlreadyHiddenStaysHiddenThroughItsInsert() {
    surface.present(false)
    fabricLaysOut(true)
    assertHidden()
  }

  @Test fun aLayoutAfterTheTabIsHiddenDoesNotDrawItAgain() {
    surface.present(true)
    surface.present(false)
    fabricLaysOut(true)
    assertHidden()
  }

  @Test fun presentationStillShowsAndHidesTheTab() {
    surface.present(false)
    fabricLaysOut(true)
    surface.present(true)
    assertShown()
    surface.present(false)
    assertHidden()
  }

  @Test fun displayNoneHidesEvenAPresentedTab() {
    surface.present(true)
    fabricLaysOut(false)
    assertEquals(View.INVISIBLE, surface.visibility)
    assertEquals(PointerEvents.NONE, surface.pointerEvents)
    fabricLaysOut(true)
    assertShown()
  }

  @Test fun aSurfaceDrawnWhileHiddenStaysVisibleButUnreachable() {
    surface.drawHidden(true)
    surface.present(false)
    fabricLaysOut(true)
    assertEquals(View.VISIBLE, surface.visibility)
    assertEquals(PointerEvents.NONE, surface.pointerEvents)
  }
}
