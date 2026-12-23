package expo.modules.wavenative.recognize

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import expo.modules.wavenative.launch.LauncherShortcut

/**
 * What every shortcut of Wave's icon opens ([LauncherShortcut]). Static shortcuts always clear
 * their target's task. This invisible, separate task forwards to Wave without clearing its task,
 * so a running session stays running. It keeps the name it had with Recognize Song alone:
 * shortcuts pinned to a home screen open it by name.
 */
class RecognizeShortcutActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val shortcut = LauncherShortcut.of(intent?.action)
    if (shortcut != null && (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) {
      startActivity(recognizeIntent(this).setAction(shortcut.action))
    }
    finish()
  }
}
