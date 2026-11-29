package expo.modules.waveglass

import org.junit.Assert.assertEquals
import org.junit.Test
import kotlin.math.pow

class PressLookTest {
  @Test
  fun `the curve is Reanimated's Easing out(exp)`() {
    // Easing.exp is 2^(10 (t - 1)); out(e) is 1 - e(1 - t).
    for (step in 0..20) {
      val t = step / 20f
      val expected = if (t >= 1f) 1f else 1f - 2f.pow(10f * ((1f - t) - 1f))
      assertEquals("at $t", expected, PressLook.ease(t), 1e-6f)
    }
  }

  @Test
  fun `the curve starts at rest and lands exactly on its target`() {
    assertEquals(0f, PressLook.ease(0f), 0f)
    assertEquals(1f, PressLook.ease(1f), 0f)
    assertEquals(1f, PressLook.ease(1.4f), 0f)
    assertEquals(0f, PressLook.ease(-0.2f), 0f)
  }

  @Test
  fun `the press takes Wave's tap time`() {
    assertEquals(140L, PressLook.DURATION_MS)
  }

  @Test
  fun `a full press sinks by its depth and dims by 35 percent`() {
    assertEquals(0.96f, PressLook.scale(1f, 0.04f, reduceMotion = false), 1e-6f)
    assertEquals(0.65f, PressLook.alpha(1f), 1e-6f)
    assertEquals(0.98f, PressLook.scale(0.5f, 0.04f, reduceMotion = false), 1e-6f)
    assertEquals(0.825f, PressLook.alpha(0.5f), 1e-6f)
  }

  @Test
  fun `at rest it is untouched`() {
    assertEquals(1f, PressLook.scale(0f, 0.04f, reduceMotion = false), 0f)
    assertEquals(1f, PressLook.alpha(0f), 0f)
  }

  @Test
  fun `reduce motion only dims`() {
    assertEquals(1f, PressLook.scale(1f, 0.04f, reduceMotion = true), 0f)
    assertEquals(0.65f, PressLook.alpha(1f), 1e-6f)
  }

  @Test
  fun `pressed and highlighted show the deeper of the two`() {
    assertEquals(0.7f, PressLook.amount(pressed = 0.7f, lit = 0.2f), 0f)
    assertEquals(1f, PressLook.amount(pressed = 0.3f, lit = 1f), 0f)
  }

  @Test
  fun `a value eases from where it is towards its target`() {
    assertEquals(0.4f, PressLook.at(0.4f, 1f, 0f), 0f)
    assertEquals(0.4f + 0.6f * PressLook.ease(0.5f), PressLook.at(0.4f, 1f, 0.5f), 1e-6f)
    assertEquals(0f, PressLook.at(0.4f, 0f, 1f), 0f)
  }
}
