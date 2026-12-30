package expo.modules.wavenative.log

import org.junit.Assert.assertEquals
import org.junit.Test

class WindowLifecycleLineTest {
  @Test fun lifecycleSnapshotIncludesOnlyWindowStructureAndState() {
    assertEquals(
      "resumed decor(attached=true, visible=true, size=1080x2400) " +
        "content(attached=true, visible=true, size=1080x2400, children=1) focus=true",
      windowLifecycleLine(
        "resumed",
        WindowLifecycleState(
          decorAttached = true,
          decorVisible = true,
          decorWidth = 1080,
          decorHeight = 2400,
          contentAttached = true,
          contentVisible = true,
          contentWidth = 1080,
          contentHeight = 2400,
          contentChildren = 1,
          hasWindowFocus = true,
        ),
      ),
    )
  }
}
