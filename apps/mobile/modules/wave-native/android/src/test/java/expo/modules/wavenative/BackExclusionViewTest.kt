package expo.modules.wavenative

import android.graphics.Rect
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class BackExclusionViewTest {
  private val view = BackExclusionView(RuntimeEnvironment.getApplication())

  @Test fun backStaysOffItsOwnBoxWhereverItIsLaidOut() {
    assertEquals(emptyList<Rect>(), view.systemGestureExclusionRects)
    view.layout(1020, 900, 1080, 1116)
    assertEquals(listOf(Rect(0, 0, 60, 216)), view.systemGestureExclusionRects)
    view.layout(1000, 900, 1080, 1140)
    assertEquals(listOf(Rect(0, 0, 80, 240)), view.systemGestureExclusionRects)
  }
}
