package expo.modules.wavenative

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TabAnchorTest {
  @Test fun waitsForStagedContentThenRestoresOnce() {
    val anchor = TabAnchor(900)
    assertNull(anchor.restore(0))
    assertNull(anchor.restore(450))
    assertEquals(900, anchor.restore(1200))
    assertNull(anchor.restore(1800))
  }

  @Test fun userScrollWinsOverLateContent() {
    val anchor = TabAnchor(1200)
    anchor.interrupt()
    assertNull(anchor.restore(1800))
    assertNull(TabAnchor(null).restore(900))
  }
}
