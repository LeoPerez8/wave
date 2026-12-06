package expo.modules.wavenative.recognize

import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

class RecognizeInboxTest {
  @Test fun `notification taps carry the result once without listening or replaying Recents`() {
    RecognizeInbox.receive(RecognizeInbox.MATCH_ACTION, match = "kept answer")
    assertFalse(RecognizeInbox.take())
    assertEquals("kept answer", RecognizeInbox.takeMatch())
    assertNull(RecognizeInbox.takeMatch())
    RecognizeInbox.receive(RecognizeInbox.MATCH_ACTION, fromHistory = true, match = "old answer")
    assertNull(RecognizeInbox.takeMatch())
  }

  @Before fun clear() {
    RecognizeInbox.take()
    RecognizeInbox.takeMatch()
    RecognizeInbox.takeSession()
    RecognizeInbox.onReceived = null
    RecognizeInbox.onMatchReceived = null
    RecognizeInbox.onSessionReceived = null
  }

  @Test fun `a Listening notification tap names its tile session once, never from Recents`() {
    var told = 0
    RecognizeInbox.onSessionReceived = { told++ }
    RecognizeInbox.receive(RecognizeInbox.SESSION_ACTION, session = 3)
    assertEquals(1, told)
    assertFalse(RecognizeInbox.take())
    assertNull(RecognizeInbox.takeMatch())
    assertEquals(3, RecognizeInbox.takeSession())
    assertNull(RecognizeInbox.takeSession())
    RecognizeInbox.receive(RecognizeInbox.SESSION_ACTION, fromHistory = true, session = 4)
    RecognizeInbox.receive(RecognizeInbox.SESSION_ACTION)
    assertNull(RecognizeInbox.takeSession())
    assertEquals(1, told)
  }

  @Test fun `of a Listening tap and another Recognize tap before JS is ready, only the later one opens`() {
    RecognizeInbox.receive(RecognizeInbox.SESSION_ACTION, session = 2)
    RecognizeInbox.receive(RecognizeInbox.MATCH_ACTION, match = "answer")
    assertNull(RecognizeInbox.takeSession())
    assertEquals("answer", RecognizeInbox.takeMatch())

    RecognizeInbox.receive(RecognizeInbox.ACTION)
    RecognizeInbox.receive(RecognizeInbox.SESSION_ACTION, session = 5)
    assertFalse(RecognizeInbox.take())
    assertEquals(5, RecognizeInbox.takeSession())

    RecognizeInbox.receive(RecognizeInbox.SESSION_ACTION, session = 6)
    RecognizeInbox.receive(RecognizeInbox.ACTION)
    assertNull(RecognizeInbox.takeSession())
    assertTrue(RecognizeInbox.take())
  }

  @Test fun `of a tile tap and a notification tap before JS is ready, only the later one opens`() {
    RecognizeInbox.receive(RecognizeInbox.ACTION)
    RecognizeInbox.receive(RecognizeInbox.MATCH_ACTION, match = "new answer")
    assertFalse(RecognizeInbox.take())
    assertEquals("new answer", RecognizeInbox.takeMatch())

    RecognizeInbox.receive(RecognizeInbox.MATCH_ACTION, match = "old answer")
    RecognizeInbox.receive(RecognizeInbox.ACTION)
    assertNull(RecognizeInbox.takeMatch())
    assertTrue(RecognizeInbox.take())
  }

  @Test fun `a cold launch stays pending until JS takes it once`() {
    RecognizeInbox.receive("dev.leoperez.wave.action.RECOGNIZE")
    assertTrue(RecognizeInbox.take())
    assertFalse(RecognizeInbox.take())
  }

  @Test fun `ordinary launches and Recents never start listening`() {
    RecognizeInbox.receive(null)
    RecognizeInbox.receive("android.intent.action.MAIN")
    RecognizeInbox.receive("android.intent.action.SEND")
    RecognizeInbox.receive("dev.leoperez.wave.action.RECOGNIZE", fromHistory = true)
    assertFalse(RecognizeInbox.take())
  }

  @Test fun `warm requests notify JS and requests before it is ready coalesce`() {
    var ready = false
    var opened = 0
    RecognizeInbox.onReceived = {
      if (ready && RecognizeInbox.take()) opened++
    }
    repeat(3) { RecognizeInbox.receive("dev.leoperez.wave.action.RECOGNIZE") }
    assertEquals(0, opened)
    ready = true
    assertTrue(RecognizeInbox.take())
    assertFalse(RecognizeInbox.take())
    RecognizeInbox.receive("dev.leoperez.wave.action.RECOGNIZE")
    assertEquals(1, opened)
    assertFalse(RecognizeInbox.take())
  }
}
