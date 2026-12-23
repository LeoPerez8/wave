package expo.modules.wavenative.launch

/**
 * The latest Search or Shuffle Favorites picked from Wave's icon, held until JS runs it
 * (`launcherShortcuts.ts`). Recognize Song's goes to
 * [expo.modules.wavenative.recognize.RecognizeInbox], with the tile's and the notifications'.
 */
class LauncherShortcutInbox : LatestInbox() {
  /** Keeps the shortcut [action] asks for. One replayed from Recents already ran. */
  fun receive(action: String?, fromHistory: Boolean) {
    if (fromHistory) return
    when (LauncherShortcut.of(action)) {
      LauncherShortcut.SEARCH -> keep("search")
      LauncherShortcut.SHUFFLE_FAVORITES -> keep("shuffleFavorites")
      LauncherShortcut.RECOGNIZE, null -> return
    }
  }

  companion object {
    val shared = LauncherShortcutInbox()
  }
}
