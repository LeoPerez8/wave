package expo.modules.wavenative.recognize

/**
 * Whether Wave's playback service holds the foreground for the match notification's Play taps
 * until JS has played (or given up). Android lets a notification tap start a foreground service
 * only around the tap, so the service goes foreground at once, before JS (maybe headless) has
 * found the song; the media notification takes over once it plays. Main thread only.
 */
class RecognizePlayForeground {
  enum class Start {
    /** Go foreground with the placeholder notification. */
    Placeholder,
    /** Already foreground for playback: renew the foreground with the media notification. */
    KeepCurrent,
  }

  enum class Settle {
    Nothing,
    /** Nothing plays: leave the foreground, taking the placeholder with it. */
    LeaveForeground,
    /** It plays: the media notification holds the foreground, so only the placeholder goes. */
    ClearPlaceholder,
  }

  private var placeholder = false

  /**
   * Whether the placeholder holds the foreground: Media3 may then replace it with the media
   * notification, but mustn't leave the foreground before the song plays.
   */
  val holding: Boolean get() = placeholder

  /** A Play tap started the service; [foreground] is whether it already was. */
  fun tap(foreground: Boolean): Start {
    if (foreground) return Start.KeepCurrent
    placeholder = true
    return Start.Placeholder
  }

  /** Every Play tap is answered; [playing] is whether playback runs or is about to. */
  fun settled(playing: Boolean): Settle {
    if (!placeholder) return Settle.Nothing
    placeholder = false
    return if (playing) Settle.ClearPlaceholder else Settle.LeaveForeground
  }
}
