package expo.modules.wavenative.files

import android.content.ContentUris
import android.content.Context
import android.media.MediaScannerConnection
import android.net.Uri
import android.provider.MediaStore
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Library Health's duplicates go to Android's trash (#2432): the MediaStore items of audio files,
 * which `MediaStore.createTrashRequest` asks the user to move there with the system's own
 * confirmation. Wave's scan skips the trashed files (their names start with a dot).
 */
object MediaTrash {
  /** What [items] found for a request's files. */
  sealed interface Items {
    /** An item for every file still on disk; empty when every one is gone already. */
    data class Found(val uris: List<Uri>) : Items

    /** Files on disk that MediaStore doesn't know, even after a scan: Android can't trash them. */
    data class Unknown(val paths: List<String>) : Items
  }

  /**
   * The MediaStore items of [paths], looked up on every storage volume; a file MediaStore hasn't
   * indexed yet is scanned first (waiting at most [scanTimeoutMs]). Files already gone are left
   * out. Blocks: call it off the main thread.
   */
  fun items(context: Context, paths: List<String>, scanTimeoutMs: Long = 10_000): Items {
    val present = paths.distinct().filter { File(it).isFile }
    // The scanner's callbacks can still write after [scan] stopped waiting for them.
    val found = ConcurrentHashMap<String, Uri>()
    query(context, present, found)
    val unindexed = present.filterNot(found::containsKey)
    if (unindexed.isNotEmpty()) scan(context, unindexed, found, scanTimeoutMs)
    // One reading of each path: a late callback can't make it known after it was found missing.
    val uris = present.associateWith { found[it] }
    val unknown = present.filter { uris[it] == null }
    return if (unknown.isEmpty()) Items.Found(present.mapNotNull { uris[it] }) else Items.Unknown(unknown)
  }

  /** Statements stay well under SQLite's 999 arguments. */
  private const val PATHS_PER_QUERY = 500

  @Suppress("DEPRECATION") // DATA is still readable, and the only way from a path to its item.
  private fun query(context: Context, paths: List<String>, into: MutableMap<String, Uri>) {
    val columns = arrayOf(MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DATA)
    for (volume in MediaStore.getExternalVolumeNames(context)) {
      val collection = MediaStore.Files.getContentUri(volume)
      for (chunk in paths.filterNot(into::containsKey).chunked(PATHS_PER_QUERY)) {
        val where = "${MediaStore.MediaColumns.DATA} IN (${chunk.joinToString(",") { "?" }})"
        runCatching {
          context.contentResolver.query(collection, columns, where, chunk.toTypedArray(), null)?.use { cursor ->
            while (cursor.moveToNext()) {
              into[cursor.getString(1)] = ContentUris.withAppendedId(collection, cursor.getLong(0))
            }
          }
        }
      }
    }
  }

  private fun scan(context: Context, paths: List<String>, into: MutableMap<String, Uri>, timeoutMs: Long) {
    val done = CountDownLatch(paths.size)
    MediaScannerConnection.scanFile(context, paths.toTypedArray(), null) { path, uri ->
      if (uri != null) into[path] = uri
      done.countDown()
    }
    done.await(timeoutMs, TimeUnit.MILLISECONDS)
  }
}
