package expo.modules.wavenative.recognize

import expo.modules.wavenative.recognize.RecognizePlayForeground.Settle
import expo.modules.wavenative.recognize.RecognizePlayForeground.Start
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RecognizePlayForegroundTest {
  @Test fun `a tap with playback in the background goes foreground with the placeholder`() {
    assertEquals(Start.Placeholder, RecognizePlayForeground().tap(foreground = false))
  }

  @Test fun `a tap while playback is already foreground keeps its own notification`() {
    assertEquals(Start.KeepCurrent, RecognizePlayForeground().tap(foreground = true))
  }

  @Test fun `a Play that didn't start playback leaves the foreground`() {
    val hold = RecognizePlayForeground()
    hold.tap(foreground = false)
    assertEquals(Settle.LeaveForeground, hold.settled(playing = false))
  }

  @Test fun `once playing, the media notification holds the foreground and the placeholder goes`() {
    val hold = RecognizePlayForeground()
    hold.tap(foreground = false)
    assertEquals(Settle.ClearPlaceholder, hold.settled(playing = true))
  }

  @Test fun `playback that was already foreground is left alone`() {
    val hold = RecognizePlayForeground()
    hold.tap(foreground = true)
    assertEquals(Settle.Nothing, hold.settled(playing = false))
    assertEquals(Settle.Nothing, hold.settled(playing = true))
  }

  @Test fun `the taps settle once`() {
    val hold = RecognizePlayForeground()
    assertEquals(Settle.Nothing, hold.settled(playing = false))
    hold.tap(foreground = false)
    hold.tap(foreground = true)
    assertEquals(Settle.LeaveForeground, hold.settled(playing = false))
    assertEquals(Settle.Nothing, hold.settled(playing = false))
  }

  @Test fun `Media3 may only take the foreground over while the placeholder holds it`() {
    val hold = RecognizePlayForeground()
    assertFalse(hold.holding)
    hold.tap(foreground = true)
    assertFalse(hold.holding)
    hold.tap(foreground = false)
    assertTrue(hold.holding)
    hold.settled(playing = true)
    assertFalse(hold.holding)
  }
}
