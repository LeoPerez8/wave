package expo.modules.wavenative.launch

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class OpeningPillTest {
  private val black = 0xFF000000.toInt()
  private val fog = 0xFFEFF4F6.toInt()
  private val ready = Opening(
    animations = true,
    action = Opening.ACTION_MAIN,
    splash = SplashGround(drawn = black, styled = black),
    pill = OpeningPill(ground = black, surface = 0xFF121B1D.toInt()),
    pillPlaced = true,
  )

  @Test
  fun theLogoBecomesAMiniPlayerInItsPlace() {
    assertNull(ready.fadesFor())
    // A ground of the owner's own: the splash opens on the default one.
    assertNull(ready.copy(pill = OpeningPill(0xFF201020.toInt(), black)).fadesFor())
  }

  @Test
  fun everythingElseFades() {
    val others = listOf(
      ready.copy(animations = false),
      ready.copy(action = "android.intent.action.VIEW"),
      ready.copy(action = "android.intent.action.SEND"),
      ready.copy(action = null),
      ready.copy(pill = null),
      ready.copy(pillPlaced = false),
      ready.copy(pill = OpeningPill(fog, fog)),
      ready.copy(splash = SplashGround(fog, fog)),
      ready.copy(splash = SplashGround(fog, black)),
      ready.copy(splash = SplashGround(null, null)),
    )
    for (opening in others) assertNotNull("$opening", opening.fadesFor())
  }

  @Test
  fun readsTheMiniPlayersColours() {
    assertEquals(OpeningPill(fog, 0xFF121B1D.toInt()), OpeningPill.parse("opening-pill:#eff4f6:#121B1D"))
    for (id in listOf(null, "", "wave-backdrop-tabs", "opening-pill:#eff4f6", "opening-pill:#fff:#000"))
      assertNull(OpeningPill.parse(id))
  }
}
