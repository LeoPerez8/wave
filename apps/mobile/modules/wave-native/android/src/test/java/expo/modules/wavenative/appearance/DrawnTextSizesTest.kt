package expo.modules.wavenative.appearance

import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class DrawnTextSizesTest {
  private fun sizes(fontScale: Float) = drawnTextSizes(RuntimeEnvironment.getApplication(), fontScale, 100)

  @Test fun `large text grows by less than the font scale`() {
    val at2 = sizes(2f)
    assertEquals(101, at2.size)
    assertEquals(0.0, at2[0], 0.01)
    assertEquals(24.0, at2[12], 0.01)
    assertEquals(28.0, at2[16], 0.01)
    assertEquals(34.0, at2[20], 0.01)
    assertEquals(100.0, at2[100], 0.01)
  }

  @Test fun `text at the standard scale and under it keeps to the scale`() {
    assertEquals(20.0, sizes(1f)[20], 0.01)
    assertEquals(17.0, sizes(0.85f)[20], 0.01)
  }
}
