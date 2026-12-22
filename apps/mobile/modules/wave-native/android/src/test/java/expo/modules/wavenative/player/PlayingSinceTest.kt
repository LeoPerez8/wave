package expo.modules.wavenative.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PlayingSinceTest {
  private val since = PlayingSince()

  @Test
  fun `a song keeps the time it started playing through later events`() {
    since.update("a", playing = false, moved = true, nowMs = 1_000)
    assertNull(since.of("a"))
    since.update("a", playing = true, moved = false, nowMs = 2_000)
    since.update("a", playing = true, moved = false, nowMs = 9_000)
    assertEquals(2_000L, since.of("a"))
  }

  @Test
  fun `a pause starts it over`() {
    since.update("a", playing = true, moved = true, nowMs = 1_000)
    since.update("a", playing = false, moved = false, nowMs = 4_000)
    assertNull(since.of("a"))
    since.update("a", playing = true, moved = false, nowMs = 6_000)
    assertEquals(6_000L, since.of("a"))
  }

  @Test
  fun `the next song, and a repeat, start their own time with no pause between`() {
    since.update("a", playing = true, moved = true, nowMs = 1_000)
    since.update("b", playing = true, moved = false, nowMs = 5_000)
    assertEquals(5_000L, since.of("b"))
    assertNull(since.of("a"))
    since.update("b", playing = true, moved = true, nowMs = 8_000)
    assertEquals(8_000L, since.of("b"))
  }
}
