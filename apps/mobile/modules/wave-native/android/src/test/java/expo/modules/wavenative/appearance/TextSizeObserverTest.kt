package expo.modules.wavenative.appearance

import android.content.res.Configuration
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class TextSizeObserverTest {
  @Test fun `each new text size is told once, other changes are not`() {
    val app = RuntimeEnvironment.getApplication()
    var told = 0
    val observer = TextSizeObserver(app) { told++ }
    val change = { set: Configuration.() -> Unit ->
      app.onConfigurationChanged(Configuration(app.resources.configuration).apply(set))
    }
    change { orientation = Configuration.ORIENTATION_LANDSCAPE }
    assertEquals(0, told)
    change { fontScale = 1.3f }
    change { fontScale = 1.3f }
    assertEquals(1, told)
    observer.close()
    change { fontScale = 2f }
    assertEquals(1, told)
  }
}
