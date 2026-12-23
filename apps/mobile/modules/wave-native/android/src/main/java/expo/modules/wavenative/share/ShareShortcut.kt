package expo.modules.wavenative.share

import expo.modules.wavenative.locale.NativeText
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import expo.modules.wavenative.launch.LauncherShortcut
import expo.modules.wavenative.launcher.LauncherIconSwitcher
import expo.modules.wavenative.log.WaveLog

/**
 * The NativeText.get("importWave") sharing shortcut (#205): a dynamic shortcut in the share target's
 * category, so the share sheet shows Wave in its direct-share row for shared text. Picking
 * it sends the share target's SEND intent to MainActivity, which [SharedTextInbox] takes
 * like any other share. The share target is in the shortcuts file the `shareShortcut`
 * config plugin writes. The shortcuts of Wave's icon ([LauncherShortcut]) are published with it.
 */
object ShareShortcut {
  /** One id, so publishing again replaces the shortcut rather than adding a second. */
  private const val ID = "import_to_wave"

  /** The share target's category: `SHARE_TARGET_CATEGORY` in plugins/shareShortcut.ts. */
  private const val CATEGORY = "dev.leoperez.wave.category.IMPORT_SHARED_LINK"

  /**
   * Publishes the shortcuts, or replaces them with up-to-date ones, off the main thread.
   * They belong to the launcher icon that is on, with its icon, so call this again after
   * the icon is switched: Android drops a shortcut whose launcher entry is turned off.
   */
  fun publish(context: Context) {
    val app = context.applicationContext
    Thread({
      runCatching { push(app) }.onFailure { WaveLog.w("WaveShareShortcut", "Couldn't publish the share shortcut", it) }
    }, "wave-share-shortcut").start()
  }

  private fun push(context: Context) {
    val packageManager = context.packageManager
    val launcher = packageManager.getLaunchIntentForPackage(context.packageName)?.component ?: return
    val icon = packageManager.getActivityInfo(launcher, 0).iconResource
    // The static entries stay disabled: these dynamic ones are labelled from NativeText, in Wave's language.
    for (shortcut in LauncherShortcut.entries) {
      val info = shortcut.info(context, launcher) { context.resources.getIdentifier(it, "mipmap", context.packageName) }
      ShortcutManagerCompat.pushDynamicShortcut(context, info)
    }
    val shortcut = ShortcutInfoCompat.Builder(context, ID)
      .setShortLabel(NativeText.get("importWave"))
      .setIcon(IconCompat.createWithResource(context, icon))
      .setActivity(launcher)
      .setRank(LauncherShortcut.entries.size)
      // Required, but the share sheet sends the share target's SEND intent instead.
      .setIntent(
        Intent(Intent.ACTION_MAIN).setComponent(LauncherIconSwitcher.launchTarget(packageManager, launcher)),
      )
      .setCategories(setOf(CATEGORY))
      .setLongLived(true)
      .apply {
        // Kept out of the long-press menu on Wave's icon. Before Android 13 AndroidX doesn't
        // publish a shortcut excluded from the launcher at all, so there it's in both.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          setExcludedFromSurfaces(ShortcutInfoCompat.SURFACE_LAUNCHER)
        }
      }
      .build()
    ShortcutManagerCompat.pushDynamicShortcut(context, shortcut)
  }
}
