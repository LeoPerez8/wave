import type {
  Appearance,
  PhoneStorage,
  ClipHint,
  FramingSquare,
  GainTagText,
  LaunchTheme,
  SongLinkHandlingState,
  SongLinkOpeners,
  TagDestination,
  TagWriteStep,
  TrashAnswer,
} from "@wave/core";
import { NativeModule, requireNativeModule } from "expo";

import type { ViewportUpdate } from "@/library/viewportDelta";

import type { AudioMeasurement, LibraryMeasurement } from "./audioMeasurement";
import { connectivityStore, type Connectivity } from "./connectivityStore";

/** One audio file as read by the native scanner (`modules/wave-native`). Tag values are raw. */
export interface NativeScannedTrack {
  readonly path: string;
  readonly sizeBytes: number;
  readonly modifiedAt: number;
  readonly title: string | null;
  readonly artist: string | null;
  /** Every value of a multi-value artist tag, each a credit of its own; [artist] is the first. */
  readonly artists?: readonly string[] | null;
  readonly album: string | null;
  readonly albumArtist: string | null;
  /** Every value of a multi-value album artist tag, as [artists]. */
  readonly albumArtists?: readonly string[] | null;
  readonly genre: string | null;
  /** Every value of a multi-value genre tag, as [artists]; [genre] is the first. */
  readonly genres?: readonly string[] | null;
  readonly releaseDate?: string | null;
  readonly year: string | null;
  readonly trackNumber: string | null;
  readonly discNumber: string | null;
  readonly compilation: boolean;
  readonly durationMs: number;
  readonly sampleRate: number | null;
  readonly bitrateKbps: number | null;
  readonly artworkHash: string | null;
  /** Lyrics in its tags or a sidecar `.lrc` beside it. */
  readonly hasLyrics: boolean;
  /** The advisory tag as tagged (`ITUNESADVISORY`, MP4 `rtng`); null without one. */
  readonly advisory?: string | null;
  /** Its ReplayGain and R128 tags as tagged (Core's `gainTags` reads them); null without any. */
  readonly loudnessTags?: GainTagText | null;
  /** The ISRC tag as tagged (Core's `isrcFromTag` reads it); null without one. */
  readonly isrc?: string | null;
}

/** Colours picked from an artwork, as signed ARGB ints. */
export interface NativeArtworkPalette {
  readonly dominant: number | null;
  readonly vibrant: number | null;
  readonly darkVibrant: number | null;
  readonly lightVibrant: number | null;
  readonly muted: number | null;
  readonly darkMuted: number | null;
  readonly lightMuted: number | null;
}

export interface NativeArtwork {
  readonly hash: string;
  readonly path: string;
  readonly thumbPath: string;
  readonly palette: NativeArtworkPalette;
}

export interface ScanProgressEvent {
  readonly scanId: number;
  readonly phase: "discovering" | "reading";
  readonly filesFound: number;
  /** Files whose tags were read so far. */
  readonly filesRead: number;
  /** Found files an incremental scan skipped because the index has them as they are. */
  readonly filesUnchanged: number;
}

/** Known files the scan didn't find; sent once, before the first batch. */
export interface ScanMissingEvent {
  readonly scanId: number;
  readonly paths: readonly string[];
}

export interface ScanBatchEvent {
  readonly scanId: number;
  readonly tracks: readonly NativeScannedTrack[];
  /** Artwork first referenced by this batch; each unique image is sent once per scan. */
  readonly artwork: readonly NativeArtwork[];
}

export interface ScanCompleteEvent {
  readonly scanId: number;
  readonly filesFound: number;
  readonly filesRead: number;
  readonly filesUnchanged: number;
  readonly cancelled: boolean;
  readonly durationMs: number;
}

interface ScanErrorEvent {
  readonly scanId: number;
  readonly message: string;
}

/** A track's lyrics as found on disk; Core's `pickLyrics` decides what to show. */
interface NativeLyrics {
  readonly embedded: string | null;
  readonly sidecar: string | null;
}

/** The outcome of the system folder picker. */
export type FolderPick =
  | { readonly status: "picked"; readonly path: string }
  | { readonly status: "cancelled" }
  /** A folder without a file path, such as the Downloads shortcut or a cloud drive. */
  | { readonly status: "unsupported" };

/** A playlist file picked with `pickPlaylistFiles` (Core's `M3uFile`, text null when unreadable). */
export interface PickedPlaylistFile {
  readonly name: string;
  /** Its absolute path, for its relative entries; null when its provider has none (a cloud drive). */
  readonly path: string | null;
  readonly text: string | null;
}

type WaveNativeEvents = {
  onParty: (
    event:
      | { id: string; action: "search"; query: string }
      | { id: string; action: "request"; token: string; guest: string; name: string | null }
      | { id: string; action: "approve" | "decline" },
  ) => void;
  onScanProgress: (event: ScanProgressEvent) => void;
  onScanMissing: (event: ScanMissingEvent) => void;
  onScanBatch: (event: ScanBatchEvent) => void;
  onScanComplete: (event: ScanCompleteEvent) => void;
  onScanError: (event: ScanErrorEvent) => void;
  /** Text was shared to Wave; `takeSharedText` has it. */
  onShareReceived: () => void;
  /** A `wave://` link reached Wave; `takeOpenedLink` has it. */
  onLinkOpened: () => void;
  /** A shortcut of Wave's icon was picked; `takeLauncherShortcut` has it. */
  onLauncherShortcut: () => void;
  /** The default network changed what `connectivity` answers. */
  onConnectivityChanged: (event: Connectivity) => void;
  /** Android changed Wave's per-app or system language. */
  onPreferredLanguagesChanged: () => void;
  /** Normalize Volume's charging job kept a result; `libraryMeasurements` has it. */
  onLibraryMeasured: () => void;
  /** Android runs the job of Wave's own fixes, or stops it (`stopped`). */
  onAutoFixJob: (event: { readonly stopped: boolean }) => void;
};

declare class WaveNativeModule extends NativeModule<WaveNativeEvents> {
  /**
   * Holds the current app frame over the app, for the theme applied next to spread from [x, y]
   * once `playThemeReveal` says it's drawn. False when the frame couldn't be taken in time.
   */
  revealThemeAt?(x: number, y: number, durationMs: number): Promise<boolean>;
  /**
   * The same for a Look and its card (left, top, right, bottom and corner radius, in window dp):
   * [opening], the next theme grows out of it; else the one showing shrinks back into it.
   */
  revealThemeFromCard?(
    card: readonly number[],
    opening: boolean,
    durationMs: number,
  ): Promise<boolean>;
  playThemeReveal?(): Promise<void>;
  /**
   * Puts a picture of the view [tag] over it, as last drawn, once its scroll has stopped; false
   * when it couldn't be taken in time. One that stands already is kept.
   */
  coverList?(tag: number): Promise<boolean>;
  /** Fades that picture out over [durationMs], once what changed under it is drawn; 0 for at once. */
  uncoverList?(durationMs: number): Promise<void>;
  phoneStorage?(): Promise<PhoneStorage>;
  /**
   * A native Playlists list's delta (#2252), converted and applied off the UI thread to the
   * dataset [source] names; false when it was refused (malformed).
   */
  publishPlaylistViewport(source: string, update: ViewportUpdate): Promise<boolean>;
  /** Forgets a native Playlists list's dataset once its screen is gone. */
  releasePlaylistViewport(source: string): void;
  /**
   * Normalize Volume: decodes the Library file at [path] as the player would
   * and measures its integrated loudness (ITU-R BS.1770) and sample peak, one
   * file at a time, on a background-priority thread of its own.
   */
  measureAudioLoudness(path: string): Promise<AudioMeasurement>;
  /** Stops the measurement running, which answers `cancelled` (Normalize Volume turned off). */
  cancelAudioMeasurement(): void;
  /**
   * Normalize Volume: the Library files the charging job measures while the
   * phone charges (the Library store's `libraryToMeasure`), as parallel lists,
   * in place of its list. None leaves it idle.
   */
  beatMethod(): number;
  /** The version M4A ends are measured under; an older APK measures every file under `beatMethod`. */
  m4aBeatMethod?(): number;
  /** What this build keeps for a song's end it can't measure; an older APK has none. */
  failedBeatEdge?(): string;
  beatEdgeKept(
    id: number,
    path: string,
    size: number,
    modifiedAt: number,
    tail: boolean,
  ): Promise<void>;
  setLibraryToMeasure(
    ids: readonly number[],
    paths: readonly string[],
    sizes: readonly number[],
    modifiedAt: readonly number[],
    tasks: readonly number[],
  ): Promise<void>;
  /** The first [limit] results the charging job keeps until the app takes them in. */
  libraryMeasurements(limit: number): Promise<LibraryMeasurement[]>;
  /** The Library store kept the charging job's results through [seq]: the job forgets them. */
  forgetLibraryMeasurements(seq: number): Promise<void>;
  /** Makes at most one medium cover from cached artwork; true when this launch's pass is done. */
  backfillMediumCover(): Promise<boolean>;
  /** Old image groups, by newest file timestamp, for the daily retention pass. */
  oldArtwork?(before: number): Promise<Record<string, number>>;
  pruneArtwork?(
    covers: string[],
    photos: string[],
    before: number,
    photoBefore: number,
  ): Promise<number>;
  /** Whether Wave holds "All files access" (MANAGE_EXTERNAL_STORAGE). */
  hasAllFilesAccess(): boolean;
  /** Opens the system settings screen where the user grants all-files access. */
  requestAllFilesAccess(): Promise<void>;
  /**
   * Android's domain verification user state for Wave: whether "Open supported links" is on, and
   * each web host its song-link filter declares with its state (Core's `songLinkHandling`).
   * Absent from an APK built before it (a JS-only repack).
   */
  songLinkHandling?(): SongLinkHandlingState;
  /** Opens Android's Open by default page for Wave. Absent from an APK built before it. */
  openLinkSettings?(): Promise<void>;
  /**
   * The app Android would open each link in now (Core's `SONG_LINK_SAMPLES`), null when it would
   * ask, open Wave or has nothing. Absent from an APK built before it (a JS-only repack).
   */
  songLinkOpeners?(links: Readonly<Record<string, string>>): SongLinkOpeners;
  /** Opens another app's Open by default page, else its App info. Absent from an APK built before it. */
  openAppLinkSettings?(packageName: string): Promise<void>;
  /** Absolute path of the shared `Music` folder. */
  getDefaultMusicFolder(): string;
  /**
   * The phone's preferred languages as BCP 47 tags, in order: Wave's own
   * language from Android's per-app list when one is set, else the system's.
   * Absent from an APK built before it (a JS-only repack).
   */
  preferredLanguages?(): string[];
  /**
   * The size in dp Android draws each whole sp at from 0 to [largest], at [fontScale] (Core's
   * `DrawnTextSizes`). Absent from an APK built before it.
   */
  drawnTextSizes?(fontScale: number, largest: number): number[];
  phoneCountry?(): string;
  /**
   * The page of route [route] closes with [animation], whatever it opened with. Heard by the pop of
   * the commit under way.
   */
  closePageWith(route: string, animation: "default" | "none" | "fade_from_bottom"): void;
  /**
   * Lets the closing page of route [route] go, held until then. With [covers], what flies home is
   * drawn over the places it left, which are hidden. Absent from an older APK.
   */
  releasePage?(route: string, covers: boolean): void;
  showCountries?(language: string): { code: string; name: string }[];
  /**
   * Posts a new invite's notification on the Playlist invites channel, a tap opening its
   * preview; false when notifications are off. Absent from an APK built before it.
   */
  postInviteNotification?(id: string, title: string, body: string, channel: string): boolean;
  /**
   * Whether the phone is online (Android checked its default network reaches
   * the internet) and on mobile data rather than Wi-Fi: the native cache,
   * which `onConnectivityChanged` follows. Read once; checks use `online()`.
   */
  connectivity(): Connectivity;
  /**
   * Whether Android counts the battery as charging (or full and plugged in) now. Absent from an
   * APK built before it.
   */
  charging?(): boolean;
  /**
   * Asks Android to run Wave's own fixes while it charges on Wi-Fi, Wave closed too, unless it
   * was asked already; off, it no longer does. This and the next two: absent from an older APK.
   */
  scheduleAutoFix?(on: boolean): void;
  /** Whether Android's job runs now and waits for `autoFixJobDone`. */
  autoFixJobWaiting?(): boolean;
  /** The job's run is over; it runs again after [nextMs] at least, or not (null). */
  autoFixJobDone?(nextMs: number | null): void;
  partyTokens(count: number): Promise<string[]>;
  partyNetwork(): Promise<import("@wave/core").PartyNetwork>;
  startPartyServer(
    address: string,
    page: string,
    expiredPage: string,
    catalogue: string,
    files: string,
  ): Promise<{ code: string; port: number }>;
  partyReply(id: string, json: string): Promise<void>;
  partyPublish(json: string): Promise<void>;
  partyNotify(
    id: string,
    channel: string,
    line: string,
    approve: string,
    decline: string,
  ): Promise<void>;
  partyCancel(id: string): Promise<void>;
  endPartyServer(): Promise<void>;
  partyActive(): Promise<boolean>;
  partyScreenAwake(keep: boolean): void;
  /**
   * The names of the folders directly inside [path], hidden ones left out, in no order; null when
   * it can't be read. Absent from an APK built before it.
   */
  subfolders?(path: string): Promise<readonly string[] | null>;
  /** Opens the system folder picker and resolves the picked folder's absolute path. */
  pickFolder(): Promise<FolderPick>;
  /** Opens the system file picker for M3U playlists; one result per picked file, none when cancelled. */
  pickPlaylistFiles(): Promise<readonly PickedPlaylistFile[]>;
  /** Opens the system file picker for files of any type (BlackPlayer's stats), read as `pickPlaylistFiles` reads them. */
  pickStatFiles(): Promise<readonly PickedPlaylistFile[]>;
  /**
   * What the clip's description says (Core's `ClipHint`), read without its text so Android shows no
   * paste notice; null when there's no clip or Wave isn't the focused app. Absent from an APK built
   * before it (a JS-only repack).
   */
  readClipHint?(): Promise<ClipHint | null>;
  /** Whether the keyboard is still turning the letters in the focused field into others (pinyin). */
  keyboardConverts?(): Promise<boolean>;
  /** The clipboard's text, or null when it holds none. Only readable while Wave is in front. */
  readClipboardText(): Promise<string | null>;
  /** Puts [text] on the clipboard, labelled [label] (Android shows its own "Copied" on 13+). */
  writeClipboardText(label: string, text: string): Promise<void>;
  /**
   * The latest text shared to Wave from another app's share sheet, once: the
   * share that started Wave or one since. Null when nothing new was shared.
   */
  takeSharedText(): string | null;
  /**
   * The latest `wave://` link opened in Wave, once: the one that started it or one since. Null
   * when there is none, or Android recreated the screen with a link already taken.
   */
  takeOpenedLink(): string | null;
  /**
   * The latest shortcut picked from Wave's icon, once ("search", "shuffleFavorites"; Recognize
   * Song has its own way in). Null when there is none, or Android brought back a screen whose
   * shortcut already ran.
   */
  takeLauncherShortcut(): string | null;
  /**
   * Starts scan [scanId], cancelling any running one. JS numbers its scans
   * in order: a start that arrives after a newer scan's never runs. The
   * known files (parallel lists) make it incremental: files with the same
   * size and modification time aren't read again, and known files under the
   * roots that are gone are reported in `onScanMissing`. Async, as the lists
   * can hold the whole Library; it resolves once the scan is queued, and its
   * events carry [scanId].
   */
  startScan(
    scanId: number,
    roots: readonly string[],
    excluded: readonly string[],
    knownPaths: readonly string[],
    knownSizes: readonly number[],
    knownModifiedAt: readonly number[],
  ): Promise<void>;
  /** Cancels scan [scanId] if it is the one running; call it once its start resolved. */
  cancelScan(scanId: number): void;
  /** A track's lyrics, unparsed: from its tags and from a sidecar `.lrc` beside it. */
  readLyrics(path: string): Promise<NativeLyrics>;
  /**
   * Deletes audio files and their sidecar `.lrc`; one outcome per path, in
   * order. MediaStore is told about the deleted ones with the media scanner's
   * next batch: along with `scanWith`, a download whose fill-in isn't done yet
   * (a quality replacement's new file), when given.
   */
  deleteFiles(
    paths: readonly string[],
    scanWith: string | null,
  ): Promise<readonly FileDeleteOutcome[]>;
  /**
   * Asks Android to move audio files to its trash, with the system's own confirmation
   * (`MediaStore.createTrashRequest`): `granted` (in the trash, or gone already), `denied`, or
   * `failed` (a file MediaStore doesn't know, or the request couldn't start). Nothing moves
   * unless granted. Needs the APK that brought it (Library Health's duplicates).
   */
  trashFiles(paths: readonly string[]): Promise<TrashAnswer>;
  /**
   * A download's fill-in is done, whatever it wrote: its file goes to the
   * media scanner with the next batch, with the file it replaced.
   */
  downloadFilledIn(path: string): Promise<void>;
  /**
   * How long each file plays (ms), read from its audio samples to their end, which proves the
   * audio is there to its end; one per path, in order, null for a file missing or unreadable.
   */
  readAudioLengths(paths: readonly string[]): Promise<readonly (number | null)[]>;
  /**
   * Downloads an artist's photo in both sizes beside the album artwork (files
   * named after [artistKey]); rejects when a download fails or isn't an image.
   */
  saveArtistPhoto(artistKey: string, thumbUrl: string, largeUrl: string): Promise<ArtistPhotoFiles>;
  /** Deletes every downloaded artist photo. */
  clearArtistPhotos(): Promise<void>;
  /**
   * Opens Android's photo picker for a playlist's image and keeps the picked
   * photo, upright, in Wave's storage as the image's original (a new file
   * each time). Null when nothing was picked; rejects when the photo can't be read.
   */
  pickPlaylistPhoto(): Promise<PlaylistPhoto | null>;
  /**
   * Saves [square] (px, Core's `framingSquare`) of the original at [path] as
   * a playlist image (new files each time); rejects when [path] isn't a
   * playlist image Wave saved or can't be read.
   */
  cropPlaylistImage(path: string, square: FramingSquare): Promise<PlaylistImageFiles>;
  /** Deletes playlist images and originals Wave saved; other paths are left alone. */
  deletePlaylistImages(paths: readonly string[]): Promise<void>;
  /**
   * Makes `alias` (an activity-alias name without the package)
   * Wave's launcher icon. It switches once Wave leaves the screen.
   */
  setLauncherIcon(alias: string): Promise<void>;
  /**
   * Shows `alias`'s icon (an activity-alias name without the package) on
   * Wave's task in Recents, from now and whenever Wave's screen starts; null
   * shows the manifest's icon.
   */
  setRecentsIcon(alias: string | null): Promise<void>;
  /**
   * The launcher alias an earlier Wave last left on, whichever build it was:
   * the icon the phone shows on an update. Null when none was recorded.
   */
  appliedLauncherAlias(): string | null;
  /**
   * Saves what the next cold start opens on (Core's `launchTheme`) and, on
   * Android 13+, picks its splash style for Android to draw.
   */
  setLaunchTheme(theme: LaunchTheme): Promise<void>;
  /** Whether a launch theme was ever saved here: an earlier Wave ran on this phone's data. */
  hasLaunchTheme(): boolean;
  /**
   * Has Android keep Wave in `appearance` (its night mode for Wave alone),
   * across restarts: the launch splash and system bars open in it.
   */
  setAppearance(appearance: Appearance): Promise<void>;
  /** Dark or light navigation-bar buttons, for the scheme Wave shows now. */
  setNavigationBarScheme(dark: boolean): Promise<void>;
  /**
   * Writes found lyrics (LRC or plain text) and genre into a song's file,
   * replacing what's there, and fills in its track number (with `discNumber`),
   * year and advisory tag (Core's `advisoryTag`: 1 explicit, 0 clean), keeping
   * any the file has, and the image at `coverUrl` as its front cover, kept
   * too when the file has one (fetched natively; one that can't be fetched,
   * or isn't a JPEG, PNG, WebP or GIF, counts as not found); null leaves a
   * field alone. A format Wave can't write
   * tags to gets the lyrics in a sidecar `.lrc` and nothing else. A file that
   * can't be written resolves `{ failed }`: which step failed, why, and the
   * file as it was then.
   */
  writeLyricsAndGenre(
    path: string,
    lyrics: string | null,
    genre: string | null,
    trackNumber: number | null,
    discNumber: number | null,
    year: number | null,
    advisory: 0 | 1 | null,
    release: {
      /** Its album's cover, fetched natively. */
      readonly coverUrl: string | null;
      /** The album a music video downloaded as a song goes on (#1952); null leaves it alone. */
      readonly album: string | null;
      /** With an album: the song moves there, its artist, number and year replacing the file's. */
      readonly albumArtist: string | null;
      /** Whether the cover replaces the file's (a music video's thumbnail). */
      readonly replaceCover: boolean;
      /** Lyrics and a genre the file has stay too, instead of being replaced. */
      readonly keepOwn?: boolean;
    } | null,
  ): Promise<NativeTagWrite | NativeTagWriteFailed>;
  /** A song file's genres as a scan reads them; null when Wave can't read or write its tags. */
  songGenres?(path: string): Promise<readonly string[] | null>;
  /**
   * Replaces every genre of the song's file with [genres], changing nothing else, only while the
   * file has exactly [expected]; with [undo], even when it can't be written whole: `tags`, `notWritten` (a format Wave doesn't write tags
   * to) or `none` (the file kept its own). Absent from an older APK.
   */
  replaceGenres?(
    path: string,
    genres: readonly string[],
    expected: readonly string[],
    undo: boolean,
  ): Promise<
    Pick<NativeTagWrite, "genre" | "track" | "artwork" | "reindexFailed"> | NativeTagWriteFailed
  >;
  /**
   * Writes a first-release date into the song's original-date tag, changing that field alone and
   * keeping one the file has: `tags`, `notWritten` (a format Wave doesn't write tags to) or `none`
   * (the file had one). A file that can't be written resolves `{ failed }`.
   */
  writeOriginalDate(
    path: string,
    date: string,
  ): Promise<{ readonly originalDate: TagDestination } | NativeTagWriteFailed>;
  /**
   * Puts a date the owner typed into the song's original-date tag, replacing the file's, or
   * takes it out ([date] null), changing that field alone: `tags`, `notWritten` (a format Wave
   * doesn't write tags to) or `none` (nothing to take out). Unlike `writeOriginalDate`, it goes
   * over a date the file has. A file that can't be written resolves `{ failed }`.
   */
  replaceOriginalDate(
    path: string,
    date: string | null,
  ): Promise<{ readonly originalDate: TagDestination } | NativeTagWriteFailed>;
}

/**
 * Where `writeLyricsAndGenre` put what it was given (Core's `TagWriteReport`)
 * and, when the tags changed or a sidecar was written, the file read again as
 * a scan reads it.
 */
export interface NativeTagWrite {
  readonly lyrics: "tags" | "sidecar" | "none";
  readonly genre: TagDestination;
  readonly trackNumber: TagDestination;
  readonly year: TagDestination;
  readonly explicit: TagDestination;
  readonly cover: TagDestination;
  /** The cover given couldn't be fetched, which isn't there being none. Absent from an older APK. */
  readonly coverMissed?: boolean;
  /** The album tag (a music video downloaded as a song's, #1952). */
  readonly album: TagDestination;
  readonly track: NativeScannedTrack | null;
  readonly artwork: NativeArtwork | null;
  /**
   * The tags are written but the file couldn't be read again for the index (`track` is null):
   * the native exception's class and message. The next scan brings the index up to date.
   */
  readonly reindexFailed?: { readonly exception: string; readonly message: string } | null;
}

/**
 * A `writeLyricsAndGenre` that failed (Core's `TagWriteFailure`): the step,
 * the native exception's class and message, and whether the file was there
 * then, with its size.
 */
export interface NativeTagWriteFailed {
  readonly failed: {
    readonly step: TagWriteStep;
    readonly exception: string;
    readonly message: string;
    readonly fileExists: boolean;
    readonly fileBytes: number | null;
  };
}

/** A saved artist photo: the large image (artist page) and the thumbnail (lists). */
export interface ArtistPhotoFiles {
  readonly path: string;
  readonly thumbPath: string;
}

/** A playlist's own image: the large one (its page) and the thumbnail (lists, Android Auto). */
interface PlaylistImageFiles {
  readonly path: string;
  readonly thumbPath: string;
}

/** A photo kept as a playlist image's original, and its size in px. */
export interface PlaylistPhoto {
  readonly path: string;
  readonly width: number;
  readonly height: number;
}

/** What became of a file `deleteFiles` was asked to delete (Core's `SongDeleteFailureReason` otherwise). */
export type FileDeleteOutcome = "deleted" | "missing" | "denied" | "readOnly" | "failed";

export const WaveNative = requireNativeModule<WaveNativeModule>("WaveNative");

/** The phone's connectivity, pushed from the native cache as it changes (`connectivityStore`). */
const connectivity = connectivityStore({
  read: () => WaveNative.connectivity(),
  subscribe: (listener) => {
    const subscription = WaveNative.addListener("onConnectivityChanged", listener);
    return () => subscription.remove();
  },
});

/** The phone's connectivity now. */
export const connectivityNow = (): Connectivity => connectivity.get();

/** Follows changes to the cached default network. */
export const subscribeConnectivity = connectivity.subscribe;

/** Whether the phone is on mobile data now; Wi-Fi when the module can't tell. */
export const onMobileData = (): boolean => connectivity.get().onMobileData;

/** The phone's preferred languages, in order (`preferredLanguages`); none from an older APK. */
export const phoneLanguages = (): readonly string[] => WaveNative.preferredLanguages?.() ?? [];

/** Follows Android locale changes without restarting the Activity or touching the player. */
export const subscribePhoneLanguages = (listener: () => void): (() => void) => {
  // Older APKs have neither the reader nor the event.
  if (!WaveNative.preferredLanguages) return () => {};
  const subscription = WaveNative.addListener("onPreferredLanguagesChanged", listener);
  return () => subscription.remove();
};

/** Whether the phone is online now; online when the module can't tell. */
export const online = (): boolean => connectivity.get().online;

/** Converts a signed ARGB int from Android into a `#rrggbb` CSS colour. */
export const argbToHex = (argb: number): string =>
  `#${((argb >>> 0) & 0xffffff).toString(16).padStart(6, "0")}`;
