package expo.modules.wavenative.recognize

/** A tile, shortcut or notification request, kept in memory until the foreground UI takes it. A newer one replaces it. */
object RecognizeInbox {
  const val ACTION = "dev.leoperez.wave.action.RECOGNIZE"
  const val MATCH_ACTION = "dev.leoperez.wave.action.RECOGNIZE_MATCH"
  const val MATCH_EXTRA = "recognizeMatch"
  /** The tile's Listening notification: the card follows the tile session it names. */
  const val SESSION_ACTION = "dev.leoperez.wave.action.RECOGNIZE_SESSION"
  const val SESSION_EXTRA = "recognizeSession"
  private var match: String? = null
  @Volatile var onMatchReceived: (() -> Unit)? = null
  /** The tile tap whose session a Listening notification tap asks for; 0 for none. */
  private var session = 0
  @Volatile var onSessionReceived: (() -> Unit)? = null
  private var pending = false
  @Volatile var onReceived: (() -> Unit)? = null

  fun receive(action: String?, fromHistory: Boolean = false, match: String? = null, session: Int = 0) {
    if (fromHistory) return
    if (action == MATCH_ACTION && match != null) {
      synchronized(this) { this.match = match; pending = false; this.session = 0 }
      onMatchReceived?.invoke()
      return
    }
    if (action == SESSION_ACTION && session != 0) {
      synchronized(this) { this.session = session; pending = false; this.match = null }
      onSessionReceived?.invoke()
      return
    }
    if (action != ACTION) return
    synchronized(this) { pending = true; this.match = null; this.session = 0 }
    onReceived?.invoke()
  }

  fun takeMatch(): String? = synchronized(this) { match.also { match = null } }

  fun takeSession(): Int? = synchronized(this) { session.takeIf { it != 0 }.also { session = 0 } }

  fun take(): Boolean = synchronized(this) { pending.also { pending = false } }
}
