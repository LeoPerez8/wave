package expo.modules.wavenative.locale

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class KeyboardLettersTest {
  @Test fun keyboardsThatTurnLettersIntoOthers() {
    for (tag in listOf("zh-CN", "ja-JP", "ko", "vi-VN", "hi-Latn")) assertTrue(tag, KeyboardLetters.converts(tag))
  }

  @Test fun keyboardsThatCommitWhatIsTyped() {
    for (tag in listOf("en-US", "pt-BR", "ru", "")) assertFalse(tag, KeyboardLetters.converts(tag))
  }
}
