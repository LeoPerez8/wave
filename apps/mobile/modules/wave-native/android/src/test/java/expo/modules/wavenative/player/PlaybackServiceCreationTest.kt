package expo.modules.wavenative.player

import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Android builds a Service before it attaches the service's context, so a field that asks the
 * context for anything throws, and Wave closes as it opens (2.5.0, #2571). Building the service
 * here runs every field initializer without a context, as Android does.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class PlaybackServiceCreationTest {
  @Test
  fun `the playback service builds before Android gives it a context`() {
    assertNotNull(Robolectric.buildService(PlaybackService::class.java).get())
  }
}
