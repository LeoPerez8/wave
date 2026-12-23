package expo.modules.wavenative.launch

/** The latest text another app's intent handed Wave, held until JS takes it. A newer one replaces it. */
open class LatestInbox {
  private var pending: String? = null

  /** Told when one arrives; WaveNativeModule sends JS the inbox's event. */
  @Volatile var onReceived: (() -> Unit)? = null

  protected fun keep(text: String) {
    synchronized(this) { pending = text }
    onReceived?.invoke()
  }

  /** The latest one, once; null when nothing new came. */
  fun take(): String? = synchronized(this) { pending.also { pending = null } }
}
