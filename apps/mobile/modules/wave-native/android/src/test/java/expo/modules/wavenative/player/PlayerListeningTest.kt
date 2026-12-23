package expo.modules.wavenative.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PlayerListeningTest {
  private val listening = PlayerListening()

  private fun update(key: String, playing: Boolean, nowMs: Long, moved: Boolean = false, over: Boolean = false) =
    listening.update(key, playing, moved, over, nowMs)

  @Test
  fun `a song keeps the time it started playing through later events`() {
    update("a", playing = false, nowMs = 1_000, moved = true)
    assertNull(listening.of("a"))
    update("a", playing = true, nowMs = 2_000)
    update("a", playing = true, nowMs = 9_000)
    assertEquals(PlayerListening.Play(2_000, 0, 2_000), listening.of("a"))
  }

  @Test
  fun `a pause isn't listened to, and the play goes on after it`() {
    update("a", playing = true, nowMs = 1_000, moved = true)
    update("a", playing = false, nowMs = 4_000)
    assertEquals(PlayerListening.Play(1_000, 3_000, null), listening.of("a"))
    update("a", playing = true, nowMs = 6_000)
    assertEquals(PlayerListening.Play(1_000, 3_000, 6_000), listening.of("a"))
  }

  @Test
  fun `the next song, and a repeat, are plays of their own with no pause between`() {
    update("a", playing = true, nowMs = 1_000, moved = true)
    update("b", playing = true, nowMs = 5_000)
    assertEquals(PlayerListening.Play(5_000, 0, 5_000), listening.of("b"))
    assertNull(listening.of("a"))
    update("b", playing = true, nowMs = 8_000, moved = true)
    assertEquals(PlayerListening.Play(8_000, 0, 8_000), listening.of("b"))
  }

  @Test
  fun `a song that ended keeps its play until it plays again, as another one`() {
    update("a", playing = true, nowMs = 1_000, moved = true)
    update("a", playing = false, nowMs = 4_000, over = true)
    update("a", playing = false, nowMs = 5_000)
    assertEquals(PlayerListening.Play(1_000, 3_000, null), listening.of("a"))
    update("a", playing = true, nowMs = 9_000)
    assertEquals(PlayerListening.Play(9_000, 0, 9_000), listening.of("a"))
  }
}
