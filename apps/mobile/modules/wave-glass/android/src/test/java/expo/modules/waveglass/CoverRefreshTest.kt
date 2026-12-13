package expo.modules.waveglass

import org.junit.Assert.assertEquals
import org.junit.Test

class CoverRefreshTest {
  @Test
  fun `the first listener refreshes covers before glass checks visibility once per frame`() {
    var passes = 0
    val covers = CoverRefresh { passes++ }
    // The cover and six glass surfaces can arrive in either order.
    repeat(7) {
      covers.beforeDraw(1000L)
      assertEquals(1, passes)
    }
    repeat(7) {
      covers.beforeDraw(1008L)
      assertEquals(2, passes)
    }
    // Even with no glass surfaces, the cover's own listener still updates it.
    covers.beforeDraw(3000L)
    assertEquals(3, passes)
  }
}
