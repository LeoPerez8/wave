package expo.modules.wavenative

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RevealCardTest {
  private val card = RevealCard(24f, 390f, 136f, 550f, 16f)

  @Test
  fun `the card starts where it was tapped and ends as the whole window`() {
    assertEquals(card, card.grown(0f, 384f, 832f))
    assertEquals(RevealCard(0f, 0f, 384f, 832f, 0f), card.grown(1f, 384f, 832f))
    assertEquals(RevealCard(12f, 195f, 260f, 691f, 8f), card.grown(0.5f, 384f, 832f))
  }

  @Test
  fun `the card's picture is whole near the card and gone past the middle`() {
    assertEquals(1f, RevealCard.pictureAlpha(0f), 0f)
    assertEquals(1f, RevealCard.pictureAlpha(0.35f), 0f)
    assertEquals(0.5f, RevealCard.pictureAlpha(0.45f), 0.001f)
    assertEquals(0f, RevealCard.pictureAlpha(1f), 0f)
  }

  @Test
  fun `only the same card turns a running reveal round`() {
    assertTrue(card.near(RevealCard(26f, 393f, 134f, 547f, 16f), 12f))
    assertFalse(card.near(RevealCard(160f, 390f, 272f, 550f, 16f), 12f))
  }
}
