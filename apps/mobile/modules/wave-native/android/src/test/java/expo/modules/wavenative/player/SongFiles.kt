package expo.modules.wavenative.player

import androidx.media3.common.MediaItem
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** A minute of silence. */
internal val SILENT_WAV: ByteArray by lazy { silentWav(60) }

/** Silence, as a WAV file the player opens without a decoder. */
internal fun silentWav(seconds: Int): ByteArray {
  val data = 8_000 * 2 * seconds
  return ByteBuffer.allocate(44 + data).order(ByteOrder.LITTLE_ENDIAN)
    .put("RIFF".toByteArray()).putInt(36 + data).put("WAVEfmt ".toByteArray())
    .putInt(16).putShort(1).putShort(1).putInt(8_000).putInt(16_000).putShort(2).putShort(16)
    .put("data".toByteArray()).putInt(data).array()
}

/** A song whose key says what its file in [folder] is: `good…` plays, anything else won't open. What follows `#` is only the key's. */
internal fun songFile(folder: File, key: String): MediaItem {
  val file = File(folder, key.substringBefore('#'))
  if (!file.exists()) file.writeBytes(if (key.startsWith("good")) SILENT_WAV else "not music ".repeat(500).toByteArray())
  return MediaItem.Builder().setMediaId(key).setUri(file.toURI().toString()).build()
}
