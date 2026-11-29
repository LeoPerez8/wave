package expo.modules.waveglass

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PressTouchTest {
  @Test
  fun `a finger down presses it and its lift restores it`() {
    val touch = PressTouch()
    assertTrue(touch.down(1_000))
    assertTrue(touch.pressed)
    assertTrue(touch.up())
    assertFalse(touch.pressed)
  }

  @Test
  fun `a cancelled touch restores it`() {
    val touch = PressTouch()
    touch.down(1_000)
    assertTrue(touch.up())
    assertFalse(touch.pressed)
  }

  @Test
  fun `sliding out of the press rect restores it and back in presses it again`() {
    val touch = PressTouch()
    touch.down(1_000)
    assertTrue(touch.move(inside = false))
    assertFalse(touch.pressed)
    assertFalse(touch.move(inside = false))
    assertTrue(touch.move(inside = true))
    assertTrue(touch.pressed)
  }

  @Test
  fun `JS's late press-in of a touch it already showed changes nothing`() {
    val touch = PressTouch()
    touch.down(1_000)
    touch.up()
    // A busy JS thread hears the tap after the finger has lifted.
    assertFalse(touch.jsPressIn(1_000.0))
    assertFalse(touch.pressed)
    assertFalse(touch.jsRelease(1_090.0))
    assertFalse(touch.pressed)
  }

  @Test
  fun `JS's press-in of an older touch than the last one shown changes nothing`() {
    val touch = PressTouch()
    touch.down(1_000)
    touch.up()
    touch.down(1_400)
    touch.up()
    assertFalse(touch.jsPressIn(1_000.0))
    assertFalse(touch.pressed)
  }

  @Test
  fun `JS's press-in while the finger is down changes nothing`() {
    val touch = PressTouch()
    touch.down(1_000)
    touch.move(inside = false)
    // Pressability's press-in on re-entering carries the move's time.
    assertFalse(touch.jsPressIn(1_200.0))
    assertFalse(touch.pressed)
  }

  @Test
  fun `a press only JS saw (in the hit slop) presses it until JS releases it`() {
    val touch = PressTouch()
    assertTrue(touch.jsPressIn(2_000.0))
    assertTrue(touch.pressed)
    assertFalse(touch.jsRelease(1_500.0))
    assertTrue(touch.pressed)
    assertTrue(touch.jsRelease(2_100.0))
    assertFalse(touch.pressed)
  }

  @Test
  fun `JS releasing a touch still down restores it until the next touch`() {
    val touch = PressTouch()
    touch.down(1_000)
    // A gesture handler took the touch over: JS hears a termination, the view no cancel.
    assertTrue(touch.jsRelease(1_200.0))
    assertFalse(touch.pressed)
    assertFalse(touch.move(inside = true))
    assertFalse(touch.pressed)
    assertFalse(touch.up())
    assertTrue(touch.down(1_500))
    assertTrue(touch.pressed)
  }

  @Test
  fun `JS's late release of an earlier touch leaves the one down pressed`() {
    val touch = PressTouch()
    touch.down(1_000)
    touch.up()
    touch.down(1_400)
    assertFalse(touch.jsRelease(1_090.0))
    assertTrue(touch.pressed)
  }

  @Test
  fun `a timestamp a fraction of a millisecond off counts as the touch shown`() {
    val touch = PressTouch()
    touch.down(1_000)
    touch.up()
    assertFalse(touch.jsPressIn(1_000.6))
    assertFalse(touch.pressed)
  }

  @Test
  fun `a press JS saw in the slop ends with a native touch of its own`() {
    val touch = PressTouch()
    touch.jsPressIn(2_000.0)
    touch.down(2_300)
    touch.up()
    assertFalse(touch.pressed)
    assertFalse(touch.jsRelease(2_100.0))
  }
}
