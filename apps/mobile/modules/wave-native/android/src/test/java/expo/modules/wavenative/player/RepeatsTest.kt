package expo.modules.wavenative.player

import androidx.media3.common.Player
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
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
