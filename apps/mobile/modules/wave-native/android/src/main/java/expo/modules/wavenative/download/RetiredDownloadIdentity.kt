package expo.modules.wavenative.download

import android.content.Context
import java.io.File
import java.nio.file.Files
import java.security.KeyStore

/** Only the old credential and switch belong to this cleanup. The journal keeps its original name. */
internal fun removeRetiredDownloadIdentity(directory: File, deleteKey: (String) -> Unit): Boolean {
  var complete = true
  for (name in listOf("soulseek-session", "soulseek-session.part", "soulseek-best-quality")) {
    try { Files.deleteIfExists(File(directory, name).toPath()) }
    catch (_: Exception) { complete = false }
  }
  try { deleteKey("wave-soulseek-session-v1") }
  catch (_: Exception) { complete = false }
  return complete
}

/** Retry locked storage on the next start. No persisted marker can mask a restored profile. */
internal object RetiredDownloadIdentity {
  @Volatile private var removed = false

  fun clean(context: Context) {
    if (removed) return
    synchronized(this) {
      if (removed) return
      removed = removeRetiredDownloadIdentity(context.noBackupFilesDir) { alias ->
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        if (store.containsAlias(alias)) store.deleteEntry(alias)
      }
    }
  }
}
