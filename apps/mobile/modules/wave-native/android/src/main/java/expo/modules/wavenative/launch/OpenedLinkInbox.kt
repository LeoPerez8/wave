package expo.modules.wavenative.launch

import android.content.Intent

/**
 * The latest `wave://` link opened with Wave already started, held until JS takes it (#2639).
 *
 * React Native emits a new link once: Expo drops it until the app has loaded, React Native drops
 * it until its context is there, and expo-router misses it until it listens. The router asks for
 * a link itself only once, for the one that started Wave, so one that comes meanwhile was lost.
 */
class OpenedLinkInbox {
  private var pending: String? = null

  /** Told when a link arrives; WaveNativeModule sends `onLinkOpened` to JS. */
  @Volatile var onReceived: (() -> Unit)? = null

  /** Keeps [link] when a `VIEW` intent opens Wave's own scheme; anything else is ignored. */
  fun receive(action: String?, link: String?) {
    if (action != Intent.ACTION_VIEW || link?.startsWith("wave:", ignoreCase = true) != true) return
    synchronized(this) { pending = link }
    onReceived?.invoke()
  }

  /** The latest link, once. */
  fun take(): String? = synchronized(this) { pending.also { pending = null } }

  companion object {
    val shared = OpenedLinkInbox()
  }
}
