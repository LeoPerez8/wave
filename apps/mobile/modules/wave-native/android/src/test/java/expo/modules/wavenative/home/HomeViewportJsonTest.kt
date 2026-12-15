package expo.modules.wavenative.home

import expo.modules.wavenative.menu.NativeMenuRow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class HomeViewportJsonTest {
  private val page = """
    {"revision":4,"longPressDelayMs":120,
     "colors":{"background":-16777216,"fill":4280427042,"foreground":-1,"secondary":-5592406,"accent":-26368},
     "menuTheme":{"surface":-1,"ink":-16777216,"danger":-65536,"hairline":520093696,"scrim":-16777216},
     "section":{"id":"magic-queue","presentation":"song","columns":2,"cards":[
       {"id":"track:7","presentation":"song","title":"Song","detail":"Artist","artwork":null,"artworkRevision":"0123abcd",
        "accessibilityLabel":"Start a Magic Queue from Song","pressLabel":"Start a Magic Queue from Song",
        "menuLabel":"More actions","width":120,"selected":false,"selecting":false,
        "menu":{"item":"track:7","revision":2,"title":"Song","rows":[
          {"action":"playNext","label":"Play Next","destructive":false,"enabled":true},
          {"action":"fixSong","label":"Fix Song","destructive":false,"enabled":false}]}}]}}
  """.trimIndent()

  @Test fun decodesColoursAsIntegersAndEachCardsWholeMenuPlan() {
    val snapshot = HomeViewportJson.decode(page)!!
    assertEquals(4L, snapshot.revision)
    assertEquals(120L, snapshot.longPressDelayMs)
    // processColor's unsigned and signed ARGB are the same colour.
    assertEquals(0xFF222222.toInt(), snapshot.colors.fill)
    assertEquals(0xFFFF9900.toInt(), snapshot.colors.accent)
    assertEquals(-65536, snapshot.menuTheme.danger)
    val card = snapshot.section.cards.single()
    assertNull(card.artwork)
    assertEquals("0123abcd", card.artworkRevision)
    assertEquals(2, snapshot.section.columns)
    assertEquals("More actions", card.menuLabel)
    assertEquals(listOf(NativeMenuRow("playNext", "Play Next", false), NativeMenuRow("fixSong", "Fix Song", false, enabled = false)), card.menu?.rows)
    assertEquals(2L, card.menu?.revision)
  }

  @Test fun refusesASnapshotWhoseMenuTheHostCannotDrawOrThatIsMalformed() {
    assertNull(HomeViewportJson.decode(page.replace("\"fixSong\"", "\"playNext\"")))
    assertNull(HomeViewportJson.decode(page.replace("\"revision\":2", "\"revision\":0")))
    assertNull(HomeViewportJson.decode("{\"revision\":1}"))
    assertNull(HomeViewportJson.decode("not json"))
  }

  @Test fun clampsTheHoldDelayToTheSettingsRange() {
    assertEquals(500L, HomeViewportJson.decode(page.replace("\"longPressDelayMs\":120", "\"longPressDelayMs\":9000"))?.longPressDelayMs)
    assertEquals(50L, HomeViewportJson.decode(page.replace("\"longPressDelayMs\":120", "\"longPressDelayMs\":1"))?.longPressDelayMs)
  }
}
