package expo.modules.wavenative.launch

import android.content.Intent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class OpenedLinkInboxTest {
  private val inbox = OpenedLinkInbox()

  @Test fun `a link that comes before JS listens waits for it, once`() {
    inbox.receive(Intent.ACTION_VIEW, "wave:///library/album/7")
    assertEquals("wave:///library/album/7", inbox.take())
    assertNull(inbox.take())
  }

  @Test fun `a link that comes while JS listens tells it`() {
    var told = 0
    inbox.onReceived = { told++ }
    inbox.receive(Intent.ACTION_VIEW, "wave://playlist-invite/a")
    assertEquals(1, told)
    assertEquals("wave://playlist-invite/a", inbox.take())
  }

  @Test fun `web links and other intents are not its own`() {
    inbox.receive(Intent.ACTION_VIEW, "https://music.youtube.com/watch?v=x")
    inbox.receive(Intent.ACTION_MAIN, "wave://settings")
    inbox.receive(Intent.ACTION_VIEW, null)
    assertNull(inbox.take())
  }
}
