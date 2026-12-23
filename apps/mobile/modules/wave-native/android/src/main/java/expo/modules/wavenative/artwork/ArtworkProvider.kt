package expo.modules.wavenative.artwork

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import expo.modules.wavenative.log.WaveLog
import java.io.File
import java.io.FileNotFoundException
import java.util.concurrent.Executors
import kotlin.concurrent.thread

/**
 * Serves cached artwork read-only to Wave's screens and to Android Auto, the media notification
 * and System UI, which can't read Wave's files: covers straight from the artwork
 * folder, online covers loaded when first asked for (Auto takes no web
 * address), and playlist mosaics drawn once from four tiles ([MosaicStore]),
 * all into the cache. Which URIs exist is [ArtworkUris]'s call; anything else is "not found".
 *
 * Exported without a permission (as Google's UAMP sample does) because Auto
 * reads it from its own process. It only reveals cover images.
 */
class ArtworkProvider : ContentProvider() {
  private val mosaics by lazy {
    val context = context!!
    val online = File(context.cacheDir, ONLINE_DIR)
    MosaicStore(
      artwork = File(context.filesDir, ARTWORK_DIR),
      mosaics = File(context.cacheDir, MOSAIC_DIR),
      cached = { addresses -> addresses.map { onlineFile(online, it) }.firstOrNull(File::isFile) },
      download = { addresses -> onlineCover(online, addresses) },
      background = Executors.newSingleThreadExecutor { work ->
        Thread(work, "WaveMosaics").apply {
          isDaemon = true
          priority = Thread.MIN_PRIORITY
        }
      },
    )
  }

  override fun onCreate(): Boolean {
    // Providers start with the process, before anything builds a player item.
    val appContext = context!!
    authority = ArtworkUris.authority(appContext.packageName)
    // Retire the old lyrics-image cache once at startup; no file IO on the main thread.
    thread(name = "WaveArtworkCleanup", isDaemon = true) {
      runCatching { File(appContext.cacheDir, "artwork-lyrics").deleteRecursively() }
        .onFailure { WaveLog.w("WaveArtwork", "Couldn't delete the old lyrics images", it) }
    }
    return true
  }

  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
    if (mode != "r") throw SecurityException("Artwork is read-only")
    val context = context ?: throw FileNotFoundException(uri.toString())
    val directory = File(context.filesDir, ARTWORK_DIR)
    val file = when (val request = ArtworkUris.parse(authority ?: "", uri.toString())) {
      is ArtworkRequest.Cover -> ArtworkUris.coverFile(directory, request.hash)
      is ArtworkRequest.Medium -> ArtworkUris.mediumFile(directory, request.hash)
      is ArtworkRequest.Thumbnail -> ArtworkUris.thumbnailFile(directory, request.hash)
      is ArtworkRequest.Online -> onlineCover(File(context.cacheDir, ONLINE_DIR), request.addresses)
      is ArtworkRequest.Mosaic ->
        if (request.side == null) mosaics.forAuto(request.tiles) else mosaics.forApp(request.tiles, request.side)
      null -> null
    } ?: throw FileNotFoundException(uri.toString())
    return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
  }

  override fun getType(uri: Uri): String? =
    when (ArtworkUris.parse(authority ?: "", uri.toString())) {
      null -> null
      // Covers keep their original format; image decoders sniff it anyway.
      is ArtworkRequest.Cover, is ArtworkRequest.Medium, is ArtworkRequest.Thumbnail, is ArtworkRequest.Online -> "image/*"
      is ArtworkRequest.Mosaic -> "image/jpeg"
    }

  private fun onlineFile(cache: File, address: String) =
    File(cache, "${ArtworkStore.hash(address.toByteArray(Charsets.UTF_8))}${ArtworkUris.ONLINE_FILE}")

  /**
   * The first of [addresses] that has an image, from [cache] or downloaded
   * into it; null when none has. Openers call on a binder thread and wait, so
   * this may block. A sharper address is tried again each time, so the stored
   * one only stands in while it can't load.
   */
  private fun onlineCover(cache: File, addresses: List<String>): File? =
    addresses.firstNotNullOfOrNull { address ->
      val target = onlineFile(cache, address)
      if (target.isFile) return@firstNotNullOfOrNull target
      runCatching {
        val image = ArtistPhotoStore.httpGet(address)
        if (ArtworkStore.extensionOf(image) == "img") return@runCatching null
        cache.mkdirs()
        ArtworkStore.writeAtomically(target, image)
        ArtworkUris.trimCache(cache, target, ONLINE_CACHE_BYTES, ArtworkUris.ONLINE_FILE)
        target
      }.getOrNull()
    }

  override fun query(
    uri: Uri,
    projection: Array<out String>?,
    selection: String?,
    selectionArgs: Array<out String>?,
    sortOrder: String?,
  ): Cursor? = null

  override fun insert(uri: Uri, values: ContentValues?): Uri? = null

  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = 0

  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0

  companion object {
    /** Where [ArtworkStore] keeps artwork, under `filesDir` (see `WaveNativeModule`). */
    const val ARTWORK_DIR = "artwork"
    private const val MOSAIC_DIR = "artwork-mosaic"
    private const val ONLINE_DIR = "artwork-online"

    /** How much the online covers may take; the oldest go past it. */
    private const val ONLINE_CACHE_BYTES = 50L * 1024 * 1024

    /** This app's artwork authority, once the provider has started (always, before any player item). */
    @Volatile
    var authority: String? = null
      private set

    /** The content URI showing cached artwork [files] (a cover, or four for a mosaic); null without any. */
    fun uriFor(files: List<String>): Uri? {
      val authority = authority ?: return null
      return ArtworkUris.forFiles(authority, files)?.let(Uri::parse)
    }

    /** The content URI showing [covers] (Core's `AutoArtwork`); null without any. */
    fun uriForCovers(covers: List<List<String>>): Uri? {
      val authority = authority ?: return null
      return ArtworkUris.forCovers(authority, covers)?.let(Uri::parse)
    }
  }
}
