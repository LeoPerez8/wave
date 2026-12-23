package expo.modules.wavenative.launch

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.graphics.drawable.IconCompat
import expo.modules.wavenative.locale.NativeText
import expo.modules.wavenative.recognize.RecognizeInbox
import expo.modules.wavenative.recognize.RecognizeShortcutActivity

/**
 * The shortcuts Wave's icon offers when held, in the order it shows them: Recognize Song keeps
 * the first place it always had. Launchers show about four, so Import to Wave, which Android 12
 * can't keep to the share sheet, comes after them.
 *
 * A shortcut pinned to the home screen is known by its [id] and opens the activity and [action] it
 * was pinned with, so neither changes. [icon] is a resource plugins/shareShortcut.ts writes.
 */
enum class LauncherShortcut(
  val id: String,
  private val label: String,
  private val icon: String,
  val action: String,
) {
  RECOGNIZE("wave_recognize_song", "recognize", "ic_recognize_shortcut", RecognizeInbox.ACTION),
  SEARCH("wave_search", "search", "ic_search_shortcut", "dev.leoperez.wave.action.SEARCH"),
  SHUFFLE_FAVORITES(
    "wave_shuffle_favorites",
    "shuffleFavorites",
    "ic_shuffle_favorites_shortcut",
    "dev.leoperez.wave.action.SHUFFLE_FAVORITES",
  );

  /** As published for [launcher], the icon that is on, labelled in Wave's language. */
  fun info(context: Context, launcher: ComponentName, iconId: (String) -> Int): ShortcutInfoCompat =
    ShortcutInfoCompat.Builder(context, id)
      .setShortLabel(NativeText.get(label))
      .setIcon(IconCompat.createWithResource(context, iconId(icon)))
      .setActivity(launcher)
      .setRank(ordinal)
      .setIntent(Intent(action).setClassName(context, RecognizeShortcutActivity::class.java.name))
      .build()

  companion object {
    fun of(action: String?): LauncherShortcut? = entries.firstOrNull { it.action == action }
  }
}
