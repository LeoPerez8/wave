package expo.modules.wavenative.launch

import android.content.Intent

/**
 * The latest `wave://` link opened in Wave, the one that started it or one since (#2639).
 *
 * React Native emits a new link once: Expo drops it until the app has loaded, React Native drops
 * it until its context is there, and expo-router misses it until it listens. The link that started
 * Wave stays on the activity, so each root mounted again would read and open it again.
 */
class OpenedLinkInbox : LatestInbox() {
  /** Keeps [link] when a `VIEW` intent opens Wave's own scheme; anything else is ignored. */
  fun receive(action: String?, link: String?) {
    if (action != Intent.ACTION_VIEW || link?.startsWith("wave:", ignoreCase = true) != true) return
    keep(link)
  }

  companion object {
    val shared = OpenedLinkInbox()
  }
}
