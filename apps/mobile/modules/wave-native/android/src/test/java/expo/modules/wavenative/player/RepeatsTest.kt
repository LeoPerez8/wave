package expo.modules.wavenative.player

import androidx.media3.common.Player
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RepeatsTest {
  private val told = mutableListOf<String>()
  private val repeats = Repeats().apply {
    listener = object : Repeats.Listener {
      override fun repeated(key: String) {
        told += "repeated $key"
      }

      override fun lapPlays(key: String) {
        told += "plays $key"
      }
    }
  }

  private fun update(key: String?, playing: Boolean, moved: Boolean = false, repeated: Boolean = false) =
    repeats.update(key, moved, repeated, playing)

  @Test
  fun `every lap is told, and that it plays`() {
    update("a", playing = true, moved = true)
    update("a", playing = true)
    repeat(2) {
      update("a", playing = true, moved = true, repeated = true)
      // The player's later events still carry the last move's reason.
      update("a", playing = true, repeated = true)
    }
    assertEquals(listOf("repeated a", "plays a", "repeated a", "plays a"), told)
  }

  @Test
  fun `a lap that loads first plays later, once`() {
    update("a", playing = false, moved = true, repeated = true)
    assertEquals(listOf("repeated a"), told)
    update("a", playing = false, repeated = true)
    update("a", playing = true, repeated = true)
    update("a", playing = false, repeated = true)
    update("a", playing = true, repeated = true)
    assertEquals(listOf("repeated a", "plays a"), told)
  }

  @Test
  fun `a lap left before it played is over`() {
    update("a", playing = false, moved = true, repeated = true)
    update("b", playing = true, moved = true)
    assertEquals(listOf("repeated a"), told)
  }

  /** The controller's state, on entry "a". */
  private fun state(status: String, isPlaying: Boolean, playWhenReady: Boolean) = mapOf(
    "status" to status, "isPlaying" to isPlaying, "playWhenReady" to playWhenReady,
    "positionMs" to 18_000.0, "durationMs" to 18_000.0, "item" to mapOf("id" to "a"),
  )

  @Test
  fun `a lap plays from its start, whatever the controller still shows`() {
    val lap = state("ready", isPlaying = true, playWhenReady = true) + ("positionMs" to 0.0)
    assertEquals(lap, Repeats.lapState("a", state("ready", isPlaying = true, playWhenReady = true)))
    // Its stream loaded first, and the controller hasn't heard that it did.
    assertEquals(lap, Repeats.lapState("a", state("buffering", isPlaying = false, playWhenReady = true)))
  }

  @Test
  fun `a pause the player hasn't got yet stands as the lap starts`() {
    val paused = state("ready", isPlaying = false, playWhenReady = false)
    assertEquals(paused + ("positionMs" to 0.0), Repeats.lapState("a", paused))
  }

  @Test
  fun `a lap of an entry the controller has left says nothing`() {
    assertNull(Repeats.lapState("b", state("ready", isPlaying = true, playWhenReady = true)))
    assertNull(Repeats.lapState("a", mapOf("item" to null, "playWhenReady" to true)))
  }

  @Test
  fun `the controller's own word of a repeat is left out, and nothing else`() {
    val repeat = Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT
    assertTrue(Repeats.toldByService(repeat, "a", heard = "a", fade = null))
    // A crossfade's handoff.
    assertFalse(Repeats.toldByService(repeat, "b", heard = "a", fade = 1))
    assertFalse(Repeats.toldByService(repeat, "b", heard = "a", fade = null))
    assertFalse(Repeats.toldByService(repeat, "a", heard = "a", fade = 1))
    assertFalse(Repeats.toldByService(Player.MEDIA_ITEM_TRANSITION_REASON_AUTO, "a", heard = "a", fade = null))
  }
}
