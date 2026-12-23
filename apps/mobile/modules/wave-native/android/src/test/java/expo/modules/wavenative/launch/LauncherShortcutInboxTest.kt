package expo.modules.wavenative.launch

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LauncherShortcutInboxTest {
  private val inbox = LauncherShortcutInbox()

  @Test fun `a shortcut picked before JS listens waits for it, once`() {
    inbox.receive("dev.leoperez.wave.action.SHUFFLE_FAVORITES", fromHistory = false)
    assertEquals("shuffleFavorites", inbox.take())
    assertNull(inbox.take())
  }

  @Test fun `quick picks before JS is ready leave the latest alone`() {
    var told = 0
    inbox.onReceived = { told++ }
    repeat(2) { inbox.receive("dev.leoperez.wave.action.SHUFFLE_FAVORITES", fromHistory = false) }
    inbox.receive("dev.leoperez.wave.action.SEARCH", fromHistory = false)
    assertEquals(3, told)
    assertEquals("search", inbox.take())
    assertNull(inbox.take())
  }

  @Test fun `Recents, Recognize Song and other launches are not its own`() {
    inbox.receive("dev.leoperez.wave.action.SEARCH", fromHistory = true)
    inbox.receive("dev.leoperez.wave.action.RECOGNIZE", fromHistory = false)
    inbox.receive("android.intent.action.MAIN", fromHistory = false)
    inbox.receive(null, fromHistory = false)
    assertNull(inbox.take())
  }
}
