package dev.wave.windows

import android.media.MediaCodec
import android.os.Bundle

/**
 * Whether the phone can still make a decoder, noted at the start and the end of a run. A run stops
 * at the first time it can't: going on could bring Android's codec service down for other apps.
 */
internal class Decoders(private val result: Bundle) {
  /** Makes an AAC decoder and lets it go. False, with the reason in [result], when it can't. */
  fun work(at: String): Boolean {
    var codec: MediaCodec? = null
    val failure = runCatching { codec = MediaCodec.createDecoderByType("audio/mp4a-latm") }.exceptionOrNull()
    codec?.release()
    if (failure != null) result.putString("STOPPED $at", "no decoder: $failure")
    else if (at == "start" || at == "end") result.putString("decoder at the $at", "ok")
    return failure == null
  }
}
