package expo.modules.wavenative.locale

import android.view.View
import android.view.inputmethod.BaseInputConnection
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import java.util.Locale

/**
 * Whether the letters in a field are still the keyboard's draft of other ones, as pinyin is of
 * Chinese. Most keyboards also hold a Latin word as a draft, but what they commit is what it says.
 */
object KeyboardLetters {
  private val CONVERTING = setOf("zh", "ja", "ko", "vi")

  fun converting(focused: View?): Boolean {
    val field = focused as? EditText ?: return false
    if (BaseInputConnection.getComposingSpanStart(field.text) < 0) return false
    val keyboard = field.context.getSystemService(InputMethodManager::class.java)
    return converts(keyboard?.currentInputMethodSubtype?.languageTag.orEmpty())
  }

  /** A keyboard's [languageTag]; one that names the Latin script writes its language in it (hi-Latn). */
  internal fun converts(languageTag: String): Boolean {
    val locale = Locale.forLanguageTag(languageTag)
    return locale.language in CONVERTING || locale.script == "Latn"
  }
}
