package expo.modules.wavenative.launch

import org.junit.Assert.assertEquals
import org.junit.Test

/** The same cases as Core's `launchLogoExit` tests. */
class LaunchLogoExitTest {
  @Test
  fun fadesImmediatelyWhenWaveIsReady() {
    assertEquals(120L, LaunchLogoExit.FADE_MS)
    assertEquals(LaunchLogoExit(0, 120), LaunchLogoExit.plan())
  }
}
