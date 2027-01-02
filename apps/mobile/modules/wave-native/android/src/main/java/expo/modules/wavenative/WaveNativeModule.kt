package expo.modules.wavenative

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Application
import android.app.usage.StorageStatsManager
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.verify.domain.DomainVerificationManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.ext.SdkExtensions
import android.os.storage.StorageManager
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import android.view.ViewGroup
import androidx.core.view.WindowInsetsControllerCompat
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.ReactContext
import com.swmansion.rnscreens.PageClose
import com.swmansion.rnscreens.Screen
import expo.modules.kotlin.Promise
import expo.modules.kotlin.events.OnActivityResultPayload
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.wavenative.appearance.AppearanceMode
import expo.modules.wavenative.appearance.TextSizeObserver
import expo.modules.wavenative.appearance.drawnTextSizes
import expo.modules.wavenative.artwork.AndroidArtworkProcessor
import expo.modules.wavenative.artwork.ArtistPhotoStore
import expo.modules.wavenative.artwork.ArtworkInfo
import expo.modules.wavenative.artwork.ArtworkProvider
import expo.modules.wavenative.artwork.ArtworkExpiry
import expo.modules.wavenative.artwork.ArtworkStore
import expo.modules.wavenative.launch.LauncherShortcutInbox
import expo.modules.wavenative.launch.OpenedLinkInbox
import expo.modules.wavenative.log.WaveLog
import expo.modules.wavenative.artwork.MediumCoverBackfill
import expo.modules.wavenative.download.AndroidMediaScans
import expo.modules.wavenative.download.ThreadPriority
import expo.modules.wavenative.files.AudioLengths
import expo.modules.wavenative.files.DeleteOutcome
import expo.modules.wavenative.files.MediaTrash
import expo.modules.wavenative.files.TrackFileDeleter
import expo.modules.wavenative.folders.TreeUris
import expo.modules.wavenative.launcher.LauncherIconRecord
import expo.modules.wavenative.launcher.LauncherIconSwitcher
import expo.modules.wavenative.launcher.TaskIcon
import expo.modules.wavenative.launch.LaunchTheme
import expo.modules.wavenative.launch.LaunchThemeStore
import expo.modules.wavenative.locale.KeyboardLetters
import expo.modules.wavenative.locale.PreferredLanguages
import expo.modules.wavenative.locale.PreferredLanguageObserver
import expo.modules.wavenative.lookup.AutoFixJobs
import expo.modules.wavenative.lyrics.LyricsReader
import expo.modules.wavenative.party.PartyHost
import expo.modules.wavenative.party.partyNetwork
import expo.modules.wavenative.net.AndroidConnectivity
import expo.modules.wavenative.net.ConnectivityState
import expo.modules.wavenative.normalize.FileLoudness
import expo.modules.wavenative.normalize.BeatEdge
import expo.modules.wavenative.normalize.LibraryMeasurements
import expo.modules.wavenative.normalize.LibraryResult
import expo.modules.wavenative.normalize.LibrarySong
import expo.modules.wavenative.playlists.AndroidPlaylistImages
import expo.modules.wavenative.playlists.PlaylistFiles
import expo.modules.wavenative.playlists.PlaylistImageStore
import expo.modules.wavenative.playlists.PlaylistReferenceView
import expo.modules.wavenative.home.HomeViewportView
import expo.modules.wavenative.playlists.PlaylistViewportView
import expo.modules.wavenative.playlists.PlaylistViewportSources
import expo.modules.wavenative.playlists.PlaylistUpdateRecord
import expo.modules.wavenative.playlists.Square
import expo.modules.wavenative.scan.KnownFile
import expo.modules.wavenative.scan.LibraryScanner
import expo.modules.wavenative.scan.ScanListener
import expo.modules.wavenative.scan.ScanProgress
import expo.modules.wavenative.scan.ScanSlot
import expo.modules.wavenative.scan.ScannedTrack
import expo.modules.wavenative.scan.Subfolders
import expo.modules.wavenative.scan.artworkToMap
import expo.modules.wavenative.scan.trackToMap
import expo.modules.wavenative.share.ClipHint
import expo.modules.wavenative.share.ShareShortcut
import expo.modules.wavenative.share.SharedTextInbox
import expo.modules.wavenative.tags.AlbumPlace
import expo.modules.wavenative.tags.AudioTagReader
import expo.modules.wavenative.tags.JAudioTaggerReader
import expo.modules.wavenative.tags.LyricsDestination
import expo.modules.wavenative.tags.MediaRetrieverTagReader
import expo.modules.wavenative.tags.CoverDownload
import expo.modules.wavenative.tags.SongTagWriter
import expo.modules.wavenative.tags.TagDestination
import expo.modules.wavenative.tags.TagWriteFailure
import expo.modules.wavenative.tags.TagWriteFile
import expo.modules.wavenative.tags.TagWriteStepException
import expo.modules.wavenative.yt.AndroidAudioDuration
import java.io.File
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** A square of a playlist image's original as JS passes it (Core's `FramingSquare`), in px. */
/**
 * What Fix Song found of a song's release for `writeLyricsAndGenre`: its album's cover (an image
 * address, fetched natively), its album (a music video downloaded as a song gets one, #1952), and
 * whether the cover replaces the one the file has (that video's thumbnail).
 */
class FoundReleaseRecord : Record {
  @Field val coverUrl: String? = null
  @Field val album: String? = null
  @Field val albumArtist: String? = null
  @Field val replaceCover: Boolean = false
  /** Lyrics and a genre the file has stay too (`SongTagWriter.write`). */
  @Field val keepOwn: Boolean = false
}

class FramingSquareRecord : Record {
  @Field val left: Int = 0
  @Field val top: Int = 0
  @Field val side: Int = 0

  fun toSquare(): Square = Square(left, top, side)
}

/**
 * Wave's native side: all-files access, the folder, playlist file and playlist image pickers, the library scanner,
 * lyrics, writing found lyrics and genre into files, deleting songs' files, saving artist photos,
 * the launch theme, the appearance (light, dark or system), the launcher icon, reading the clipboard and text shared to Wave. Scans run one at a time on a background thread and
 * stream results to JS as events:
 * `onScanProgress`, `onScanMissing`, `onScanBatch`, `onScanComplete` and
 * `onScanError`, each carrying the `scanId` returned by `startScan`.
 */
class WaveNativeModule : Module() {
  private val libraryMeasured: () -> Unit = { sendEvent("onLibraryMeasured") }
  private val autoFixJob: (Boolean) -> Unit = { sendEvent("onAutoFixJob", mapOf("stopped" to it)) }
  private val scanExecutor: ExecutorService = Executors.newSingleThreadExecutor { runnable ->
    Thread(runnable, "wave-scanner").apply { priority = Thread.NORM_PRIORITY - 1 }
  }
  private val scans = ScanSlot()
  private val lyricsReader by lazy {
    LyricsReader(AudioTagReader(primary = JAudioTaggerReader(), fallback = MediaRetrieverTagReader()))
  }
  private var preferredLanguages: PreferredLanguageObserver? = null
  private var textSize: TextSizeObserver? = null
  private var stopConnectivity: (() -> Unit)? = null
  /** Only touched on the main thread, where the pickers start and their results arrive. */
  private var pendingFolderPick: Promise? = null
  private var pendingPlaylistPick: Promise? = null
  private var pendingImagePick: Promise? = null
  private var pendingTrash: Promise? = null

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("WaveNative")
    Function("beatMethod") { BeatEdge.METHOD }
    Function("m4aBeatMethod") { BeatEdge.M4A_METHOD }
    Function("failedBeatEdge") { BeatEdge.FAILED }
    AsyncFunction("beatEdgeKept") { id: Double, path: String, size: Double, modifiedAt: Double, tail: Boolean ->
      val task = if (tail) LibrarySong.TAIL else LibrarySong.HEAD
      LibraryMeasurements.playerKept(context, LibrarySong(id.toLong(), path, size.toLong(), modifiedAt.toLong(), task))
    }

    Events(
      "onParty",
      "onScanProgress",
      "onScanMissing",
      "onScanBatch",
      "onScanComplete",
      "onScanError",
      "onShareReceived",
      "onLinkOpened",
      "onLauncherShortcut",
      "onConnectivityChanged",
      "onPreferredLanguagesChanged",
      "onLibraryMeasured",
      "onAutoFixJob",
    )

    // A share can arrive before JS listens: it stays in the inbox until `takeSharedText`.
    OnCreate {
      expo.modules.wavenative.locale.NativeLanguage.init(context)
      preferredLanguages = PreferredLanguageObserver(context) { sendEvent("onPreferredLanguagesChanged") }
      // React Native's own resume check, run now: it sends JS the new size if it changed.
      textSize = TextSizeObserver(context) {
        ((appContext.reactContext as? ReactContext)?.getNativeModule("DeviceInfo") as? LifecycleEventListener)
          ?.onHostResume()
      }
      SharedTextInbox.onReceived = { sendEvent("onShareReceived") }
      OpenedLinkInbox.shared.onReceived = { sendEvent("onLinkOpened") }
      LauncherShortcutInbox.shared.onReceived = { sendEvent("onLauncherShortcut") }
      // The charging job kept a result: JS takes it into the Library store.
      LibraryMeasurements.onKept = libraryMeasured
      AutoFixJobs.onChange = autoFixJob
      // JS keeps its own copy of the cache (`connectivityStore`), pushed on each change.
      stopConnectivity = appContext.reactContext?.let { react ->
        AndroidConnectivity.cache(react).listen { sendEvent("onConnectivityChanged", connectivityToMap(it)) }
      }
    }

    View(LibraryViewportView::class) {
      Name("LibraryViewportView")
      Events("onAction", "onContentHeight")
      Prop("snapshot") { view: LibraryViewportView, snapshot: String? -> view.setSnapshot(snapshot) }
    }

    View(TabSurface::class) {
      Name("TabSurface")
      Prop("tabRoute") { view: TabSurface, route: String? -> view.restoreRoute(route) }
      Events("onSurfaceBack")
      Prop("surfaceActive") { view: TabSurface, active: Boolean -> view.activate(active) }
      Prop("handlesBack") { view: TabSurface, enabled: Boolean -> view.handleBack(enabled) }
      Prop("presented") { view: TabSurface, shown: Boolean -> view.present(shown) }
      Prop("drawsHidden") { view: TabSurface, enabled: Boolean -> view.drawHidden(enabled) }
    }

    View(BackExclusionView::class) { Name("BackExclusion") }

    View(RowIconView::class) {
      Name("RowIcon")
      Prop("paths") { view: RowIconView, paths: List<String> -> view.paths = paths }
      Prop("stroke") { view: RowIconView, stroke: Float -> view.stroke = stroke }
      Prop("ink") { view: RowIconView, ink: Int -> view.ink = ink }
    }

    Function("hasAllFilesAccess") { Environment.isExternalStorageManager() }

    View(PlaylistReferenceView::class) {
      Name("PlaylistReferenceView")
      Events("onCommand", "onTiming")
      Prop("descriptor") { view: PlaylistReferenceView, json: String? -> view.bind(json) }
    }

    View(HomeViewportView::class) {
      Name("HomeViewportView")
      Events("onAction", "onWindow", "onMenuOpen", "onTiming")
      Prop("snapshot") { view: HomeViewportView, snapshot: String? -> view.setSnapshot(snapshot) }
      Prop("timing") { view: HomeViewportView, on: Boolean -> view.timing = on }
    }

    View(PlaylistViewportView::class) {
      Name("PlaylistViewportView")
      Prop("timing") { view: PlaylistViewportView, enabled: Boolean -> view.timed = enabled }
      Events("onCommand", "onTiming", "onAnchor", "onOffset", "onScrollState", "onNeedMenus", "onMenuOpen")
      Prop("source") { view: PlaylistViewportView, key: String? -> view.setSource(key) }
      // React's children are the list's head and foot, carried as cells of its one RecyclerView.
      GroupView<PlaylistViewportView> {
        AddChildView { parent, child: android.view.View, index -> parent.addSlot(child, index) }
        GetChildCount { parent -> parent.slotCount() }
        GetChildViewAt { parent, index -> parent.slotAt(index) }
        RemoveChildView { parent, child: android.view.View -> parent.removeSlot(child) }
        RemoveChildViewAt { parent, index -> parent.removeSlotAt(index) }
      }
      AsyncFunction("scrollToOffset") { view: PlaylistViewportView, offset: Double, animated: Boolean ->
        view.host.scrollToOffset((offset * view.resources.displayMetrics.density).toInt(), animated)
      }.runOnQueue(Queues.MAIN)
      AsyncFunction("scrollToFoot") { view: PlaylistViewportView, animated: Boolean ->
        view.host.scrollToFoot(animated)
      }.runOnQueue(Queues.MAIN)
    }

    /**
     * A native Playlists list's delta (#2252), converted and applied off the UI thread: its rows
     * as typed columns, its order, mode and checks. The list showing [source] gets it diffed.
     */
    AsyncFunction("publishPlaylistViewport") { source: String, update: PlaylistUpdateRecord ->
      val started = System.nanoTime()
      val decoded = update.decode(context.resources.displayMetrics.density) ?: return@AsyncFunction false
      PlaylistViewportSources.of(appContext, source).publish(decoded, (System.nanoTime() - started) / 1e6)
      true
    }

    /** Forgets a list's dataset once its screen is gone; a JS reload forgets them all (OnDestroy). */
    Function("releasePlaylistViewport") { source: String -> PlaylistViewportSources.release(appContext, source) }

    /**
     * Normalize Volume: decodes the Library file at [path] as the player does and measures its
     * integrated loudness (BS.1770) and sample peak (`FileLoudness`), on the meter thread. Answers
     * `{ kind: "measured", loudness, peak }`, or `unmeasurable`, `unreadable` or `cancelled`.
     */
    AsyncFunction("measureAudioLoudness") { path: String, promise: Promise ->
      // The meter thread is the charging job's too: the queue's measurement goes first.
      LibraryMeasurements.meter(context).forQueue(path) { outcome ->
        FileLoudness.report(outcome)
        promise.resolve(
          when (outcome) {
            is FileLoudness.Outcome.Measured -> mapOf("kind" to "measured", "loudness" to outcome.loudness, "peak" to outcome.peak)
            is FileLoudness.Outcome.Unmeasurable -> mapOf("kind" to "unmeasurable")
            FileLoudness.Outcome.Unreadable -> mapOf("kind" to "unreadable")
            FileLoudness.Outcome.Cancelled -> mapOf("kind" to "cancelled")
          },
        )
      }
    }

    /** Stops the measurement running, which answers `cancelled` (Normalize Volume turned off). */
    Function("cancelAudioMeasurement") { LibraryMeasurements.cancelQueue() }

    /**
     * Normalize Volume: the Library files the charging job measures (the Library store's
     * `libraryToMeasure`), as parallel lists, in place of its list. None leaves it idle.
     */
    AsyncFunction("setLibraryToMeasure") { ids: List<Double>, paths: List<String>, sizes: List<Double>, modifiedAt: List<Double>, tasks: List<Int> ->
      require(ids.size == paths.size && ids.size == sizes.size && ids.size == modifiedAt.size && ids.size == tasks.size) { "Song lists differ in length" }
      LibraryMeasurements.hand(
        context,
        ids.indices.map { LibrarySong(ids[it].toLong(), paths[it], sizes[it].toLong(), modifiedAt[it].toLong(), tasks[it]) },
      )
    }

    /** The first [limit] results the charging job keeps until the app takes them in (`LibraryMeasurement`). */
    AsyncFunction("libraryMeasurements") { limit: Int ->
      LibraryMeasurements.results(context, limit).map { result ->
        val song = result.song
        val file = mapOf("seq" to result.seq.toDouble(), "id" to song.id.toDouble(), "path" to song.path, "sizeBytes" to song.sizeBytes.toDouble(), "modifiedAt" to song.modifiedAt.toDouble())
        val edges = buildMap<String, Any> {
          if (result.current) {
            result.head?.let { put("head", it) }
            result.tail?.let { put("tail", it) }
          }
          if (isNotEmpty()) put("method", result.method)
        }
        val extra = if (edges.isEmpty()) emptyMap() else mapOf("edges" to edges)
        file + extra + when (result.kind) {
          LibraryResult.Kind.EDGES -> mapOf("kind" to "edges")
          LibraryResult.Kind.MEASURED -> mapOf("kind" to "measured", "loudness" to result.loudness, "peak" to result.peak)
          LibraryResult.Kind.UNMEASURABLE -> mapOf("kind" to "unmeasurable")
          LibraryResult.Kind.UNREADABLE -> mapOf("kind" to "unreadable")
        }
      }
    }

    /** The Library store kept the charging job's results through [seq]: the job forgets them. */
    AsyncFunction("forgetLibraryMeasurements") { seq: Double -> LibraryMeasurements.forget(context, seq.toLong()) }

    // Our own UID needs no usage-access grant. Keep the volume readings independent
    // of the package stats, whose dataBytes already include cacheBytes.
    AsyncFunction("phoneStorage") {
      val manager = context.getSystemService(StorageStatsManager::class.java)
      val volume = StorageManager.UUID_DEFAULT
      val wave = runCatching { manager?.queryStatsForUid(volume, android.os.Process.myUid()) }.getOrNull()
      mapOf(
        "app" to wave?.appBytes?.toDouble(),
        "dataIncludingCache" to wave?.dataBytes?.toDouble(),
        "cache" to wave?.cacheBytes?.toDouble(),
        "free" to runCatching { manager?.getFreeBytes(volume)?.toDouble() }.getOrNull(),
        "capacity" to runCatching { manager?.getTotalBytes(volume)?.toDouble() }.getOrNull(),
      )
    }

    /** Opens the system "All files access" screen for Wave. Re-check access when the app is active again. */
    AsyncFunction("requestAllFilesAccess") {
      openSystemSettings(
        Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, packageUri()),
        // Some OEM builds only have the list screen.
        Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION),
      )
    }

    /**
     * Whether Android lets Wave open the song links its VIEW filter declares (docs/spec.md, "Opening
     * a song link"): Android's domain verification user state for Wave, with "Open supported links"
     * as `allowed` and each declared web host's state (0 none, 1 selected, 2 verified). Core's
     * `songLinkHandling` reads it. minSdk is 31, so every Wave has the API.
     */
    Function("songLinkHandling") {
      val state =
        try {
          context.getSystemService(DomainVerificationManager::class.java)
            ?.getDomainVerificationUserState(context.packageName)
        } catch (e: PackageManager.NameNotFoundException) {
          null
        }
      mapOf(
        "allowed" to (state?.isLinkHandlingAllowed ?: false),
        "hosts" to (state?.hostToStateMap ?: emptyMap<String, Int>()),
      )
    }

    /** Opens Android's Open by default page for Wave. Re-read `songLinkHandling` when the app is active again. */
    AsyncFunction("openLinkSettings") {
      openSystemSettings(
        Intent(Settings.ACTION_APP_OPEN_BY_DEFAULT_SETTINGS, packageUri()),
        // Some OEM builds lack it: App info leads there.
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri()),
      )
    }

    /**
     * The app Android would open each link in now ([links]: a name to an `https` link, Core's
     * `SONG_LINK_SAMPLES`), as its package and label, or null when Android would ask, would open
     * Wave itself, or has nothing. Another app's domain verification state can't be read, so this
     * goes by what Android would open. The hosts must be in the manifest's `<queries>`, or Android
     * hides the apps that open them.
     */
    Function("songLinkOpeners") { links: Map<String, String> ->
      links.mapValues { (_, link) -> linkOpener(link) }
    }

    /** Opens another app's Open by default page, else its App info. */
    AsyncFunction("openAppLinkSettings") { packageName: String ->
      val uri = Uri.parse("package:$packageName")
      openSystemSettings(
        Intent(Settings.ACTION_APP_OPEN_BY_DEFAULT_SETTINGS, uri),
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, uri),
      )
    }

    /**
     * Whether the phone is online (Android checked its default network reaches the internet) and
     * on mobile data rather than Wi-Fi: the cached answer, read once by JS, which then follows
     * `onConnectivityChanged`.
     */
    AsyncFunction("partyTokens") { count: Int ->
      val random = java.security.SecureRandom()
      val encoder = java.util.Base64.getUrlEncoder().withoutPadding()
      List(count) { encoder.encodeToString(ByteArray(12).also(random::nextBytes)) }
    }
    AsyncFunction("partyNetwork") { partyNetwork(context)?.describe() ?: mapOf("kind" to "none") }
    AsyncFunction("startPartyServer") { address: String, page: String, expiredPage: String, catalogue: String, files: String ->
      checkNotNull(PartyHost.current).start(address, page, expiredPage, catalogue, files) { sendEvent("onParty", it) }
    }
    AsyncFunction("partyReply") { id: String, json: String -> PartyHost.current?.reply(id, json); Unit }
    AsyncFunction("partyPublish") { json: String -> PartyHost.current?.publish(json); Unit }
    AsyncFunction("partyNotify") { id: String, channel: String, line: String, approve: String, decline: String ->
      PartyHost.current?.notify(id, channel, line, approve, decline); Unit
    }
    AsyncFunction("partyCancel") { id: String -> PartyHost.current?.cancel(id); Unit }
    AsyncFunction("endPartyServer") { PartyHost.current?.end(); Unit }
    AsyncFunction("partyActive") { PartyHost.current?.active() == true }
    Function("partyScreenAwake") { keep: Boolean ->
      appContext.currentActivity?.let { activity ->
        activity.runOnUiThread {
          val flag = android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
          if (keep) activity.window.addFlags(flag) else activity.window.clearFlags(flag)
        }
      }
      Unit
    }

    Function("connectivity") { connectivityToMap(AndroidConnectivity.cache(context).current) }
    /** Whether the battery is charging, or full and plugged in: Wave fixes the Library on its own only then. */
    Function("charging") { context.getSystemService(android.os.BatteryManager::class.java)?.isCharging == true }
    /** Wave's own fixes with Wave closed ([AutoFixJobs]). */
    Function("scheduleAutoFix") { on: Boolean -> AutoFixJobs.schedule(context, on) }
    Function("autoFixJobWaiting") { AutoFixJobs.waiting() }
    Function("autoFixJobDone") { nextMs: Double? -> AutoFixJobs.done(nextMs?.toLong()) }

    /** The system region's country code (Settings › Followed Artists › Country starts from it). */
    Function("phoneCountry") { android.content.res.Resources.getSystem().configuration.locales[0].country }
    /** Every ISO country, named in [language] and sorted by that name. */
    Function("showCountries") { language: String ->
      val display = java.util.Locale.forLanguageTag(language)
      java.util.Locale.getISOCountries().map { code ->
        mapOf("code" to code, "name" to java.util.Locale("", code).getDisplayCountry(display))
      }.sortedWith(compareBy(java.text.Collator.getInstance(display)) { it["name"] })
    }
    /** A new invite's notification, on its own channel; false when it couldn't post. */
    Function("postInviteNotification") { id: String, title: String, body: String, channel: String ->
      expo.modules.wavenative.invites.InviteNotifications.post(context, id, title, body, channel)
    }
    /** The phone's preferred languages, in order: Wave's per-app language when set, else the system's. */
    Function("preferredLanguages") { PreferredLanguages.read(context) }
    /** Called in React's commit that removes the page, on its thread, so the pop finds it. */
    Function("closePageWith") { route: String, animation: String ->
      PageClose.set(
        route,
        when (animation) {
          "none" -> Screen.StackAnimation.NONE
          "fade_from_bottom" -> Screen.StackAnimation.FADE_FROM_BOTTOM
          else -> Screen.StackAnimation.DEFAULT
        },
      )
    }
    /** The closing page can go; [covers]: what flies home from it is drawn over its places. */
    Function("releasePage") { route: String, covers: Boolean -> PageClose.release(route, covers) }
    /** What Android draws text at, by size, at a font scale. */
    Function("drawnTextSizes") { fontScale: Double, largest: Int ->
      drawnTextSizes(context, fontScale.toFloat(), largest)
    }

    Function("getDefaultMusicFolder") {
      @Suppress("DEPRECATION")
      Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MUSIC).absolutePath
    }

    /** The names of the folders directly inside [path]; null when it can't be read. */
    AsyncFunction("subfolders") Coroutine { path: String ->
      withContext(Dispatchers.IO) { Subfolders.of(File(path)) }
    }

    /**
     * Opens the system folder picker. Resolves `{ status: "picked", path }`,
     * `{ status: "cancelled" }`, or `{ status: "unsupported" }` for folders
     * without a file path (Downloads, cloud providers).
     */
    AsyncFunction("pickFolder") { promise: Promise ->
      val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
      pendingFolderPick?.resolve(mapOf("status" to "cancelled"))
      pendingFolderPick = promise
      activity.startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), PICK_FOLDER_REQUEST)
    }.runOnQueue(Queues.MAIN)

    /**
     * Opens the system file picker for one or more M3U playlists. Resolves one
     * `{ name, path, text }` per picked file (none when cancelled): its file
     * name, its absolute path when its provider has one, and its text, or null
     * when it couldn't be read. The files are read off the main thread.
     */
    AsyncFunction("pickPlaylistFiles") { promise: Promise ->
      val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
      pendingPlaylistPick?.resolve(emptyList<Map<String, Any?>>())
      pendingPlaylistPick = promise
      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = "*/*"
        putExtra(Intent.EXTRA_MIME_TYPES, PlaylistFiles.MIME_TYPES)
        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
      }
      activity.startActivityForResult(intent, PICK_PLAYLISTS_REQUEST)
    }.runOnQueue(Queues.MAIN)

    /**
     * Opens the system file picker for one or more files of any type (BlackPlayer's
     * `.bpstat` track stats have no MIME type of their own) and resolves them as
     * `pickPlaylistFiles` does.
     */
    AsyncFunction("pickStatFiles") { promise: Promise ->
      val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
      pendingPlaylistPick?.resolve(emptyList<Map<String, Any?>>())
      pendingPlaylistPick = promise
      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = "*/*"
        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
      }
      activity.startActivityForResult(intent, PICK_PLAYLISTS_REQUEST)
    }.runOnQueue(Queues.MAIN)

    /**
     * Opens Android's photo picker (the document picker where there is none)
     * for a playlist's image. Resolves `{ path, width, height }` of the picked
     * photo kept upright in Wave's storage as the image's original
     * ([PlaylistImageStore], a new file each time), or null when nothing was
     * picked; rejects when the photo can't be read. The photo is processed off
     * the main thread.
     */
    AsyncFunction("pickPlaylistPhoto") { promise: Promise ->
      val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
      pendingImagePick?.resolve(null)
      pendingImagePick = promise
      activity.startActivityForResult(imagePickerIntent(), PICK_IMAGE_REQUEST)
    }.runOnQueue(Queues.MAIN)

    /**
     * Crops [square] (px, Core's `framingSquare`) out of the original at [path]
     * (one `pickPlaylistPhoto` kept, or an image saved before originals were)
     * and saves it as a playlist image. Resolves `{ path, thumbPath }` (new
     * files each time); rejects when [path] isn't one of Wave's playlist
     * images or can't be read.
     */
    AsyncFunction("cropPlaylistImage") { path: String, square: FramingSquareRecord ->
      val store = playlistImages()
      if (!store.owns(path)) throw IllegalArgumentException("Not a playlist image: $path")
      try {
        val (large, thumb) = AndroidPlaylistImages.squareJpegs(path, square.toSquare())
        store.save(large, thumb).toMap()
      } catch (e: OutOfMemoryError) {
        throw IllegalStateException("The photo is too big", e)
      }
    }

    /** Deletes playlist images and originals Wave saved; other paths are left alone. */
    AsyncFunction("deletePlaylistImages") { paths: List<String> -> playlistImages().delete(paths) }

    /**
     * The text on the clipboard, or null when it holds none (Import from a Link offers a
     * playlist link from it). Android only lets the app in front read it.
     */
    AsyncFunction("readClipboardText") {
      val clipboard = context.getSystemService(ClipboardManager::class.java)
      clipboard?.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString()
    }.runOnQueue(Queues.MAIN)

    /** Whether the keyboard is turning the letters typed so far into others (`KeyboardLetters`). */
    AsyncFunction("keyboardConverts") {
      KeyboardLetters.converting(appContext.currentActivity?.currentFocus)
    }.runOnQueue(Queues.MAIN)

    /**
     * What the clip's description says (Core's `ClipHint`), without reading its text, so Android shows
     * no paste notice; null when there's no clip or Wave isn't the focused app (Android 10+ hides it).
     */
    AsyncFunction("readClipHint") {
      ClipHint.of(context.getSystemService(ClipboardManager::class.java)?.primaryClipDescription)
    }.runOnQueue(Queues.MAIN)

    /** Puts [text] on the clipboard, labelled [label] (Copy Link on the song share sheet). */
    AsyncFunction("writeClipboardText") { label: String, text: String ->
      val clipboard = context.getSystemService(ClipboardManager::class.java)
        ?: throw IllegalStateException("No clipboard")
      clipboard.setPrimaryClip(ClipData.newPlainText(label, text))
    }.runOnQueue(Queues.MAIN)

    /** The latest text shared to Wave from another app, once; null when nothing new was shared. */
    Function("takeSharedText") { SharedTextInbox.take() }

    /** The latest `wave://` link opened since Wave started, once; null when there is none. */
    Function("takeOpenedLink") { OpenedLinkInbox.shared.take() }

    /** The latest Search or Shuffle Favorites picked from Wave's icon, once; null when there is none. */
    Function("takeLauncherShortcut") { LauncherShortcutInbox.shared.take() }

    OnActivityResult { _, payload ->
      when (payload.requestCode) {
        PICK_FOLDER_REQUEST -> onFolderPicked(payload)
        PICK_PLAYLISTS_REQUEST -> onPlaylistsPicked(payload)
        PICK_IMAGE_REQUEST -> onImagePicked(payload)
        TRASH_REQUEST -> onTrashAnswered(payload)
      }
    }

    /**
     * Scans [roots] minus [excluded] as scan [scanId] (JS numbers its scans in order), cancelling
     * any scan in progress. The known files (parallel lists of path, size and modification time)
     * make it incremental: unchanged files aren't read again and missing ones are reported.
     * Async: the lists can hold the whole Library, so they cross and are indexed off the JS
     * thread. Resolves once the scan is queued; its events carry [scanId].
     */
    AsyncFunction("startScan") {
        scanId: Int,
        roots: List<String>,
        excluded: List<String>,
        knownPaths: List<String>,
        knownSizes: List<Double>,
        knownModifiedAt: List<Double>,
      ->
      require(knownPaths.size == knownSizes.size && knownPaths.size == knownModifiedAt.size) {
        "Known file lists differ in length"
      }
      val known = HashMap<String, KnownFile>(knownPaths.size * 2)
      for (i in knownPaths.indices) {
        known[knownPaths[i]] = KnownFile(knownSizes[i].toLong(), knownModifiedAt[i].toLong())
      }
      // Null when a newer scan already started: this one's start arrived late and never runs.
      val cancelled = scans.claim(scanId)
      if (cancelled != null) {
        val artworkDir = File(context.filesDir, "artwork")
        scanExecutor.execute {
          runScan(scanId, cancelled, roots.map(::File), excluded.map(::File), known, artworkDir)
        }
      }
    }

    /** Encodes at most one cached cover. JS calls again only on a free turn; no tag rescan. */
    AsyncFunction("oldArtwork") { before: Double ->
      ArtworkExpiry(File(context.filesDir, "artwork")).old(before.toLong())
    }
    AsyncFunction("pruneArtwork") { covers: List<String>, keptPhotos: List<String>, before: Double, photoBefore: Double ->
      ArtworkExpiry(File(context.filesDir, "artwork")).prune(covers, keptPhotos, before.toLong(), photoBefore.toLong())
    }
    AsyncFunction("backfillMediumCover") { mediumCovers.value.step() }

    Function("cancelScan") { scanId: Int -> scans.cancel(scanId) }

    /**
     * A track's lyrics, unparsed: `{ embedded, sidecar }`, each the text or
     * null. Read on a background thread when the Lyrics view asks for them.
     */
    AsyncFunction("readLyrics") { path: String ->
      val sources = lyricsReader.read(File(path))
      mapOf("embedded" to sources.embedded, "sidecar" to sources.sidecar)
    }

    /**
     * Deletes songs' audio files (and their sidecar `.lrc`), one outcome per
     * path, in order: `deleted`, `missing`, `denied`, `readOnly` or `failed`.
     * Other apps' view of the media (MediaStore) is told about the deleted ones
     * with the media scanner's next batch (#455): along with [scanWith], a
     * download whose fill-in isn't done yet (a quality replacement's new file),
     * when given.
     */
    AsyncFunction("deleteFiles") { paths: List<String>, scanWith: String? ->
      val deleter = TrackFileDeleter(isReadOnly = { file ->
        Environment.getExternalStorageState(file) == Environment.MEDIA_MOUNTED_READ_ONLY
      })
      val outcomes = paths.map { deleter.delete(File(it)) }
      val deleted = paths.filterIndexed { i, _ -> outcomes[i] == DeleteOutcome.DELETED }
      if (deleted.isNotEmpty()) AndroidMediaScans.get(context).add(deleted, with = scanWith)
      outcomes.map { it.id }
    }

    /**
     * Asks Android to move audio files to its trash, with the system's own confirmation
     * (`MediaStore.createTrashRequest`; Library Health's duplicates, #2432). Resolves `granted`
     * (they are in the trash, or were gone already), `denied` (the user said no), `failed` (a
     * file MediaStore doesn't know, or the request couldn't start) or `busy` (another request's
     * confirmation is still up: that one is left alone, its answer goes to its own caller).
     * Nothing moves unless granted.
     */
    AsyncFunction("trashFiles") { paths: List<String>, promise: Promise ->
      val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
      if (pendingTrash != null) {
        WaveLog.w("WaveTrash", "A trash request is still waiting for its answer; this one asks nothing")
        promise.resolve("busy")
        return@AsyncFunction
      }
      pendingTrash = promise
      val app = context.applicationContext
      Thread({
        val items = runCatching { MediaTrash.items(app, paths) }
          .onFailure { WaveLog.w("WaveTrash", "Couldn't find the files to trash", it) }
          .getOrNull()
        activity.runOnUiThread { askToTrash(activity, promise, items) }
      }, "wave-trash-request").start()
    }.runOnQueue(Queues.MAIN)

    /**
     * A download's fill-in is done, whatever it wrote: its file goes to the
     * media scanner with the next batch, with the file it replaced (#455).
     */
    AsyncFunction("downloadFilledIn") { path: String -> AndroidMediaScans.get(context).release(path) }

    /**
     * How long each file plays in milliseconds, read from its audio samples to their end (which
     * proves the audio is there to its end), in order; null for a file missing or unreadable.
     * Runs off the main thread.
     */
    AsyncFunction("readAudioLengths") { paths: List<String> ->
      AudioLengths { file -> AndroidAudioDuration.of(file) }.read(paths).map { it?.toDouble() }
    }

    /**
     * Downloads an artist's photo in both sizes beside the album artwork and
     * resolves `{ path, thumbPath }`; rejects when either download fails or
     * isn't an image (nothing is kept then). Runs off the main thread.
     */
    AsyncFunction("saveArtistPhoto") { artistKey: String, thumbUrl: String, largeUrl: String ->
      artistPhotos().save(artistKey, thumbUrl, largeUrl).toMap()
    }

    /** Deletes every downloaded artist photo. */
    AsyncFunction("clearArtistPhotos") { artistPhotos().clear() }

    /**
     * Makes [alias] (an activity-alias name without the package)
     * Wave's launcher icon once Wave leaves the screen; see [LauncherIconSwitcher].
     */
    AsyncFunction("setLauncherIcon") { alias: String ->
      launcherIcons().request(alias)
    }.runOnQueue(Queues.MAIN)

    /**
     * Shows [alias]'s icon (null: the manifest's) on Wave's task in Recents, now
     * and whenever Wave returns to the foreground; see [TaskIcon].
     */
    AsyncFunction("setRecentsIcon") { alias: String? ->
      taskIcon.show(alias, appContext.currentActivity)
    }

    /**
     * The launcher alias an earlier Wave last left on, whichever build it was;
     * null when none did. JS keeps that icon on the update (see [LauncherIconRecord]).
     */
    Function("appliedLauncherAlias") { LauncherIconRecord.lastApplied(LauncherIconRecord.preferences(context)) }

    /**
     * Writes found lyrics (LRC or plain text) and genre into a song's file,
     * replacing what is there, and fills in its track number (with the disc),
     * year, advisory tag (1 explicit, 0 clean), album and front cover ([release]: the image at its
     * `coverUrl`, fetched here; one that can't be fetched counts as not found), keeping any the
     * file has but a cover [release] says to replace; null leaves that field alone (see
     * [SongTagWriter]). Resolves `{ lyrics, genre, trackNumber, year, explicit, cover, album }`, where
     * each went (`tags`, `sidecar`, `notWritten` or `none`), and, when the tags
     * changed, the file read again as a scan reads it (`track`, `artwork`) so
     * the index can be updated. A failure resolves `{ failed }` instead
     * ([TagWriteFailure]: the step, the exception, and the file as it was then),
     * so the app log can say why. Off the main thread, at background priority
     * (#455); the media scanner hears of the file with its next batch, or
     * once a download's fill-in is done (`downloadFilledIn`).
     */
    AsyncFunction("writeLyricsAndGenre") {
        path: String,
        lyrics: String?,
        genre: String?,
        trackNumber: Int?,
        discNumber: Int?,
        year: Int?,
        advisory: Int?,
        release: FoundReleaseRecord?,
      ->
      val file = File(path)
      // The file as the write finds it: a failed write may cut it short or rename it.
      val before = TagWriteFile.of(file)
      try {
        ThreadPriority.during {
          // A cover that can't be fetched is one not found: the rest is still written.
          val cover = release?.coverUrl?.let { url ->
            runCatching { CoverDownload.fetch(url, timeoutMs = 10_000) }
              .onFailure { WaveLog.w("WaveLookup", "Couldn't fetch a cover for Fix Song", it) }
              .getOrNull()
          }
          val report =
            SongTagWriter().write(
              file,
              lyrics,
              genre,
              AlbumPlace(trackNumber, discNumber, year),
              advisory?.takeIf { it == 0 || it == 1 },
              cover = cover,
              album = release?.album,
              replaceCover = release?.replaceCover == true,
              albumArtist = release?.albumArtist,
              keepOwn = release?.keepOwn == true,
            )
          val tagsChanged =
            report.lyrics == LyricsDestination.TAGS ||
              listOf(report.genre, report.trackNumber, report.year, report.explicit, report.cover, report.album).any { it == TagDestination.TAGS }
          // A sidecar alone leaves the tags as they were, but the index learns the song has lyrics.
          val reindex = tagsChanged || report.lyrics == LyricsDestination.SIDECAR
          // A download's file waits for its fill-in to be done (`downloadFilledIn`), so it's scanned once.
          if (tagsChanged) AndroidMediaScans.get(context).add(listOf(path))
          report.toMap() + ("coverMissed" to (release?.coverUrl != null && cover == null)) + indexedAgain(file, reindex)
        }
      } catch (e: TagWriteStepException) {
        mapOf("failed" to TagWriteFailure.of(e, before).toMap())
      }
    }

    /** A song file's genres as a scan reads them; null when Wave can't read or write its tags. */
    AsyncFunction("songGenres") { path: String ->
      try {
        ThreadPriority.during { SongTagWriter().genres(File(path)) }
      } catch (e: TagWriteStepException) {
        null
      }
    }

    /**
     * Replaces every genre of a song's file with [genres], with [SongTagWriter.replaceGenres], only
     * while the file still has exactly [expected]; [undo] is asked for, so written even in place. Resolves `{ genre }`: `tags`, `notWritten`
     * (a format Wave doesn't write tags to) or `none` (the file kept its own), with the file read
     * again (`track`, `artwork`) once written. A failure resolves `{ failed }`, as `writeLyricsAndGenre`'s.
     */
    AsyncFunction("replaceGenres") { path: String, genres: List<String>, expected: List<String>, undo: Boolean ->
      val file = File(path)
      val before = TagWriteFile.of(file)
      try {
        ThreadPriority.during {
          val written = SongTagWriter().replaceGenres(file, genres, expected, wholeOnly = !undo).genre
          if (written == TagDestination.TAGS) AndroidMediaScans.get(context).add(listOf(path))
          mapOf("genre" to written.id) + indexedAgain(file, written == TagDestination.TAGS)
        }
      } catch (e: TagWriteStepException) {
        mapOf("failed" to TagWriteFailure.of(e, before).toMap())
      }
    }

    /**
     * Writes a first-release [date] into a song's original-date tag ([OriginalDate]) with
     * [SongTagWriter], which changes that field alone and keeps one the file already has.
     * Resolves `{ originalDate }`: `tags`, `notWritten` (a format Wave doesn't write tags to)
     * or `none` (the file had one). A failure resolves `{ failed }`, as `writeLyricsAndGenre`'s.
     * The index already has the date: the next scan reads the file again, and finds it.
     */
    AsyncFunction("writeOriginalDate") { path: String, date: String ->
      val file = File(path)
      val before = TagWriteFile.of(file)
      try {
        ThreadPriority.during {
          val report = SongTagWriter().write(file, lyrics = null, genre = null, originalDate = date)
          if (report.originalDate == TagDestination.TAGS) AndroidMediaScans.get(context).add(listOf(path))
          mapOf("originalDate" to report.originalDate.id)
        }
      } catch (e: TagWriteStepException) {
        mapOf("failed" to TagWriteFailure.of(e, before).toMap())
      }
    }

    /**
     * Puts a release [date] the owner typed into a song's original-date tag, replacing the one
     * the file has, or takes it out ([date] null), with [SongTagWriter.replaceOriginalDate]:
     * unlike `writeOriginalDate`, which keeps a date the file has, this is the owner's own
     * correction. Resolves `{ originalDate }`: `tags`, `notWritten` (a format Wave doesn't write
     * tags to) or `none` (nothing to take out). A failure resolves `{ failed }`.
     */
    AsyncFunction("replaceOriginalDate") { path: String, date: String? ->
      val file = File(path)
      val before = TagWriteFile.of(file)
      try {
        ThreadPriority.during {
          val report = SongTagWriter().replaceOriginalDate(file, date)
          if (report.originalDate == TagDestination.TAGS) AndroidMediaScans.get(context).add(listOf(path))
          mapOf("originalDate" to report.originalDate.id)
        }
      } catch (e: TagWriteStepException) {
        mapOf("failed" to TagWriteFailure.of(e, before).toMap())
      }
    }

    /** Whether a launch theme was ever saved: Wave ran before on this phone's data. */
    Function("hasLaunchTheme") { LaunchThemeStore.isSaved(context) }

    /** Captures the current frame in memory and reveals the next applied theme from a swatch. */
    AsyncFunction("revealThemeAt") { x: Double, y: Double, durationMs: Double, promise: Promise ->
      val activity = appContext.currentActivity ?: return@AsyncFunction promise.resolve(false)
      ThemeReveal.fromPoint(activity, x, y, durationMs) { promise.resolve(it) }
    }.runOnQueue(Queues.MAIN)

    /**
     * The same for a Look: [opening], the next colours grow out of its card (a rect in window dp and
     * its corner radius) until they fill the screen; else the ones showing shrink back into it.
     */
    AsyncFunction("revealThemeFromCard") { card: List<Double>, opening: Boolean, durationMs: Double, promise: Promise ->
      val activity = appContext.currentActivity ?: return@AsyncFunction promise.resolve(false)
      if (card.size != 5) return@AsyncFunction promise.resolve(false)
      val (left, top, right, bottom, radius) = card.map { it.toFloat() }
      ThemeReveal.fromCard(activity, RevealCard(left, top, right, bottom, radius), opening, durationMs) { promise.resolve(it) }
    }.runOnQueue(Queues.MAIN)

    /** The colours a reveal waits for are committed: it runs. */
    AsyncFunction("playThemeReveal") { ThemeReveal.play() }.runOnQueue(Queues.MAIN)

    /** Puts a picture of a list over it, for the list to change underneath. */
    AsyncFunction("coverList") { list: ViewGroup, promise: Promise ->
      val activity = appContext.currentActivity ?: return@AsyncFunction promise.resolve(false)
      ListPicture.cover(activity, list) { promise.resolve(it) }
    }.runOnQueue(Queues.MAIN)

    /** The list's change is committed: the picture fades, and this answers once it's gone. */
    AsyncFunction("uncoverList") { durationMs: Double, promise: Promise ->
      ListPicture.uncover(durationMs) { promise.resolve(null) }
    }.runOnQueue(Queues.MAIN)

    /** Saves Core's `launchTheme` for the next cold start and picks its splash (Android 13+). */
    AsyncFunction("setLaunchTheme") { theme: Map<String, Any?> ->
      val launch = LaunchTheme.fromJs(theme) ?: throw IllegalArgumentException("Malformed launch theme: $theme")
      LaunchThemeStore.save(context, launch)
      appContext.currentActivity?.let { LaunchThemeStore.applySplash(it, launch) }
    }

    /** Keeps Wave in Settings › Appearance's scheme (`system`, `light` or `dark`), across restarts too. */
    AsyncFunction("setAppearance") { appearance: String ->
      if (!AppearanceMode.apply(context, appearance)) {
        throw IllegalArgumentException("Unknown appearance: $appearance")
      }
    }

    /**
     * Dark or light navigation-bar buttons for the scheme Wave shows. Android
     * picks them as the activity starts; this follows a switch made while Wave
     * is open, in Settings or by Android under System.
     */
    AsyncFunction("setNavigationBarScheme") { dark: Boolean ->
      val window = appContext.currentActivity?.window ?: return@AsyncFunction
      WindowInsetsControllerCompat(window, window.decorView).isAppearanceLightNavigationBars = !dark
    }.runOnQueue(Queues.MAIN)

    // JS may have saved the launch theme without an activity (Android Auto starts it headless).
    OnActivityEntersForeground {
      preferredLanguages?.refresh()
      appContext.currentActivity?.let {
        LaunchThemeStore.applySplash(it, LaunchThemeStore.load(context))
        // Recents can lose the icon even when the same activity resumes (#2349).
        taskIcon.applyTo(it)
      }
    }

    OnDestroy {
      // Its native Playlists lists' datasets go with this React context (#2252).
      PlaylistViewportSources.close(appContext)
      if (mediumCovers.isInitialized()) mediumCovers.value.close()
      preferredLanguages?.close()
      preferredLanguages = null
      textSize?.close()
      textSize = null
      SharedTextInbox.onReceived = null
      OpenedLinkInbox.shared.onReceived = null
      LauncherShortcutInbox.shared.onReceived = null
      if (LibraryMeasurements.onKept === libraryMeasured) LibraryMeasurements.onKept = null
      if (AutoFixJobs.onChange === autoFixJob) AutoFixJobs.onChange = null
      stopConnectivity?.invoke()
      stopConnectivity = null
      scans.cancelAll()
      scanExecutor.shutdownNow()
      launcherIconSwitcher?.let { switcher ->
        appContext.reactContext?.let { (it.applicationContext as Application).unregisterActivityLifecycleCallbacks(switcher) }
      }
      launcherIconSwitcher = null
      if (taskIconLazy.isInitialized()) taskIcon.close()
    }
  }

  private val taskIconLazy = lazy { TaskIcon(context.applicationContext) }
  private val taskIcon by taskIconLazy

  /** Created on first use (on the main thread) and told when Wave's activities stop. */
  private var launcherIconSwitcher: LauncherIconSwitcher? = null

  private fun packageUri(): Uri = Uri.parse("package:${context.packageName}")

  /**
   * The app Android would open [link] in now, as its package and label; null when Android would
   * ask, would open Wave itself, or has nothing.
   */
  @Suppress("DEPRECATION") // resolveActivity(Intent, ResolveInfoFlags) is API 33+; minSdk is 31.
  private fun linkOpener(link: String): Map<String, String>? {
    val packageManager = context.packageManager
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(link)).addCategory(Intent.CATEGORY_BROWSABLE)
    val activity = packageManager.resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo
      ?: return null
    // The chooser ("android"'s ResolverActivity) means Android would ask.
    if (activity.packageName == "android" || activity.name.endsWith("ResolverActivity")) return null
    if (activity.packageName == context.packageName) return null
    return mapOf(
      "packageName" to activity.packageName,
      "label" to activity.applicationInfo.loadLabel(packageManager).toString(),
    )
  }

  /** Starts a system settings page, Wave's or another app's, or [fallback] where the phone lacks it. */
  private fun openSystemSettings(page: Intent, fallback: Intent) {
    val activity = appContext.currentActivity
    val launcher: Context = activity ?: context
    fun launch(intent: Intent) {
      if (activity == null) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      launcher.startActivity(intent)
    }
    try {
      launch(page)
    } catch (e: ActivityNotFoundException) {
      launch(fallback)
    }
  }

  private fun launcherIcons(): LauncherIconSwitcher =
    launcherIconSwitcher ?: context.applicationContext.let { app ->
      LauncherIconSwitcher(
        app,
        // A picker Wave opened is over it: switching now could close Wave's task under it.
        isBusy = {
          pendingFolderPick != null || pendingPlaylistPick != null || pendingImagePick != null ||
            pendingTrash != null
        },
        // The share shortcut belonged to the icon just turned off.
        onSwitched = { ShareShortcut.publish(app) },
      ).also {
        (app as Application).registerActivityLifecycleCallbacks(it)
        launcherIconSwitcher = it
      }
    }

  /** Shows Android's trash confirmation for [items], unless a newer request took its place. */
  private fun askToTrash(activity: Activity, promise: Promise, items: MediaTrash.Items?) {
    if (pendingTrash !== promise) return
    fun answer(value: String) {
      pendingTrash = null
      promise.resolve(value)
    }
    if (items is MediaTrash.Items.Unknown) {
      WaveLog.w("WaveTrash", "MediaStore doesn't know ${items.paths.size} file(s); nothing was trashed")
    }
    val uris = (items as? MediaTrash.Items.Found)?.uris ?: return answer("failed")
    if (uris.isEmpty()) return answer("granted")
    try {
      val request = MediaStore.createTrashRequest(activity.contentResolver, uris, true)
      activity.startIntentSenderForResult(request.intentSender, TRASH_REQUEST, null, 0, 0, 0)
    } catch (e: Exception) {
      WaveLog.w("WaveTrash", "Couldn't ask Android to trash the files", e)
      answer("failed")
    }
  }

  private fun onTrashAnswered(payload: OnActivityResultPayload) {
    val promise = pendingTrash ?: return
    pendingTrash = null
    promise.resolve(if (payload.resultCode == Activity.RESULT_OK) "granted" else "denied")
  }

  private fun onFolderPicked(payload: OnActivityResultPayload) {
    val promise = pendingFolderPick ?: return
    pendingFolderPick = null
    val uri = payload.data?.data
    if (payload.resultCode != Activity.RESULT_OK || uri == null) {
      promise.resolve(mapOf("status" to "cancelled"))
      return
    }
    val documentId = runCatching { DocumentsContract.getTreeDocumentId(uri) }.getOrNull()
    val path = TreeUris.toPath(uri.authority, documentId, ::volumeDirectory)
    promise.resolve(
      if (path == null) mapOf("status" to "unsupported") else mapOf("status" to "picked", "path" to path),
    )
  }

  private fun onPlaylistsPicked(payload: OnActivityResultPayload) {
    val promise = pendingPlaylistPick ?: return
    pendingPlaylistPick = null
    val data = payload.data
    if (payload.resultCode != Activity.RESULT_OK || data == null) {
      promise.resolve(emptyList<Map<String, Any?>>())
      return
    }
    val clip = data.clipData
    val uris = if (clip != null) List(clip.itemCount) { clip.getItemAt(it).uri } else listOfNotNull(data.data)
    Thread({ promise.resolve(uris.map(::readPlaylistFile)) }, "wave-playlist-import").start()
  }

  /**
   * Android's photo picker, images only: built in from Android 13, and on
   * Android 12 through the SDK extension Google Play system updates bring.
   * Without it, the document picker for images.
   */
  @SuppressLint("InlinedApi", "NewApi")
  private fun imagePickerIntent(): Intent =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ||
      SdkExtensions.getExtensionVersion(Build.VERSION_CODES.R) >= 2
    ) {
      Intent(MediaStore.ACTION_PICK_IMAGES).apply { type = "image/*" }
    } else {
      Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = "image/*"
      }
    }

  private fun onImagePicked(payload: OnActivityResultPayload) {
    val promise = pendingImagePick ?: return
    pendingImagePick = null
    val uri = payload.data?.data
    if (payload.resultCode != Activity.RESULT_OK || uri == null) {
      promise.resolve(null)
      return
    }
    val resolver = context.contentResolver
    val store = playlistImages()
    Thread({
      try {
        val original = AndroidPlaylistImages.original(resolver, uri)
        promise.resolve(
          mapOf(
            "path" to store.saveOriginal(original.jpeg),
            "width" to original.width,
            "height" to original.height,
          ),
        )
      } catch (e: Exception) {
        promise.reject("ERR_PLAYLIST_IMAGE", "Couldn't read the photo", e)
      } catch (e: OutOfMemoryError) {
        promise.reject("ERR_PLAYLIST_IMAGE", "The photo is too big", e)
      }
    }, "wave-playlist-image").start()
  }

  private fun playlistImages() =
    PlaylistImageStore(File(File(context.filesDir, ArtworkProvider.ARTWORK_DIR), PlaylistImageStore.DIRECTORY))

  /** `{ name, path, text }` of a picked playlist file; see `pickPlaylistFiles`. */
  private fun readPlaylistFile(uri: Uri): Map<String, Any?> {
    val resolver = context.contentResolver
    val name = runCatching {
      resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
        if (cursor.moveToFirst()) cursor.getString(0) else null
      }
    }.getOrNull() ?: uri.lastPathSegment ?: "Playlist"
    val documentId = runCatching { DocumentsContract.getDocumentId(uri) }.getOrNull()
    val path = PlaylistFiles.documentPath(uri.authority, documentId, ::volumeDirectory)
      ?: PlaylistFiles.mediaStoreId(uri.authority, documentId)?.let(::mediaStorePath)
    val text = runCatching {
      resolver.openInputStream(uri)?.use(PlaylistFiles::readText)
    }.getOrNull()
    return mapOf("name" to name, "path" to path, "text" to text)
  }

  /** A MediaStore file's absolute path (readable with all-files access), for downloads picked by id. */
  private fun mediaStorePath(id: Long): String? = runCatching {
    val uri = ContentUris.withAppendedId(MediaStore.Files.getContentUri("external"), id)
    @Suppress("DEPRECATION")
    context.contentResolver.query(uri, arrayOf(MediaStore.MediaColumns.DATA), null, null, null)?.use { cursor ->
      if (cursor.moveToFirst()) cursor.getString(0) else null
    }
  }.getOrNull()

  private val mediumCovers = lazy {
    val processor = AndroidArtworkProcessor()
    MediumCoverBackfill(File(context.filesDir, "artwork")) { original, target ->
      original.length() <= ArtworkStore.MAX_IMAGE_BYTES && processor.medium(original.readBytes(), target)
    }
  }

  private fun artistPhotos() = ArtistPhotoStore(File(File(context.filesDir, "artwork"), "artists"))

  /** Reads single files the way a scan does (same tag reader and artwork store). */
  private fun singleFileScanner() =
    LibraryScanner(
      tagReader = AudioTagReader(primary = JAudioTaggerReader(), fallback = MediaRetrieverTagReader()),
      artworkStore = ArtworkStore(File(context.filesDir, "artwork"), AndroidArtworkProcessor()),
    )

  /**
   * [file] read again for the index once its tags were [written], as JS takes it. The tags are on
   * disk: a file that can't be read again is a re-index failure, not a failed write. It goes back
   * without the track, with why, and the next scan brings the index up to date (as when JS's own
   * save of it fails).
   */
  private fun indexedAgain(file: File, written: Boolean): Map<String, Any?> {
    val indexed =
      if (!written) Result.success(null to null)
      else try { Result.success(singleFileScanner().index(file)) } catch (e: Exception) { Result.failure(e) }
    val (track, artwork) = indexed.getOrNull() ?: (null to null)
    return mapOf(
      "track" to track?.let(::trackToMap),
      "artwork" to artwork?.let(::artworkToMap),
      "reindexFailed" to indexed.exceptionOrNull()?.let { mapOf("exception" to it.javaClass.name, "message" to it.message.orEmpty()) },
    )
  }

  /** The root of a storage volume: `primary` or the UUID of an SD card or USB drive. */
  private fun volumeDirectory(volumeId: String): File? {
    if (volumeId == "primary") {
      @Suppress("DEPRECATION")
      return Environment.getExternalStorageDirectory()
    }
    val storage = context.getSystemService(StorageManager::class.java) ?: return null
    return storage.storageVolumes.firstOrNull { it.uuid.equals(volumeId, ignoreCase = true) }?.directory
  }

  private fun runScan(
    id: Int,
    cancelled: AtomicBoolean,
    roots: List<File>,
    excluded: List<File>,
    known: Map<String, KnownFile>,
    artworkDir: File,
  ) {
    try {
      val scanner = LibraryScanner(
        tagReader = AudioTagReader(primary = JAudioTaggerReader(), fallback = MediaRetrieverTagReader()),
        artworkStore = ArtworkStore(artworkDir, AndroidArtworkProcessor()),
        threads = Runtime.getRuntime().availableProcessors().coerceIn(2, 4),
      )
      val summary = scanner.scan(
        roots,
        excluded,
        object : ScanListener {
          override fun onProgress(progress: ScanProgress) {
            sendEvent(
              "onScanProgress",
              mapOf(
                "scanId" to id,
                "phase" to progress.phase.id,
                "filesFound" to progress.filesFound,
                "filesRead" to progress.filesRead,
                "filesUnchanged" to progress.filesUnchanged,
              ),
            )
          }

          override fun onMissing(paths: List<String>) {
            sendEvent("onScanMissing", mapOf("scanId" to id, "paths" to paths))
          }

          override fun onBatch(tracks: List<ScannedTrack>, artwork: List<ArtworkInfo>) {
            sendEvent(
              "onScanBatch",
              mapOf(
                "scanId" to id,
                "tracks" to tracks.map(::trackToMap),
                "artwork" to artwork.map(::artworkToMap),
              ),
            )
          }
        },
        isCancelled = cancelled::get,
        known = known,
      )
      sendEvent(
        "onScanComplete",
        mapOf(
          "scanId" to id,
          "filesFound" to summary.filesFound,
          "filesRead" to summary.filesRead,
          "filesUnchanged" to summary.filesUnchanged,
          "cancelled" to summary.cancelled,
          "durationMs" to summary.durationMs.toDouble(),
        ),
      )
    } catch (e: Throwable) {
      sendEvent("onScanError", mapOf("scanId" to id, "message" to (e.message ?: e.toString())))
    } finally {
      scans.finished(id)
    }
  }

  private fun connectivityToMap(state: ConnectivityState) =
    mapOf("online" to state.online, "onMobileData" to state.onMobileData, "metered" to state.metered)

  private companion object {
    const val PICK_FOLDER_REQUEST = 0x5741
    const val PICK_PLAYLISTS_REQUEST = 0x5742
    const val PICK_IMAGE_REQUEST = 0x5743
    const val TRASH_REQUEST = 0x5744
  }
}
