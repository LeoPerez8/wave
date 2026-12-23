package expo.modules.wavenative.share

import android.content.Intent
import expo.modules.wavenative.launch.LatestInbox

/**
 * Text shared to Wave from another app's share sheet (the `text/plain` SEND intent filter in
 * app.config.ts, or the "Import to Wave" [ShareShortcut]), or a song or playlist link tapped in
 * another app (the VIEW filter there), held until JS takes it ([SharedText] says what counts). The main
 * activity's intents arrive here from [expo.modules.wavenative.WaveNativePackage]: the one that
 * started it and any later one (a share with Wave already open). Only the latest share is kept.
 */
object SharedTextInbox : LatestInbox() {
  /** Keeps [intent]'s text when it's a share of text or a tapped web link; anything else is ignored. */
  fun receive(intent: Intent?) {
    keep(SharedText.of(intent) ?: return)
  }
}
