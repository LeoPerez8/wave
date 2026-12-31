import { sql, type SQL } from "drizzle-orm";
import type { PlaySnapshot, PlaylistRecommendationTrack, YtAlbumSong } from "@wave/core";
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  sqliteView,
  text,
} from "drizzle-orm/sqlite-core";

/**
 * Library schema. The store is the single owner of these tables; every change
 * goes with a new migration in `migrations.ts` (drizzle-kit doesn't run in agent
 * sessions, so migrations are written by hand and must match this file).
 *
 * `*_sort` columns hold Core sort keys and are compared with BINARY collation.
 * `key` columns hold Core identity keys.
 */

/** A row named by a Core identity key: its id, key, display name and sort key. */
const keyedNameColumns = () => ({
  id: integer("id").primaryKey({ autoIncrement: true }),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  sort: text("sort").notNull(),
});

export const artists = sqliteTable(
  "artists",
  {
    ...keyedNameColumns(),
    /**
     * The artist's image, an album cover picked by Core's `artistArtwork`;
     * null for none (the initial placeholder). Re-picked after every scan.
     */
    artworkHash: text("artwork_hash").references((): AnySQLiteColumn => artwork.hash),
    /**
     * The name as a follow keys it (Core's `followArtistKey`), so the followed artists' albums
     * are found by index (#1552). Written with the name; null on a row from before migration
     * `0072_artist_follow_keys` until the launch's `keyFollowArtists` or the next save keys it.
     */
    followKey: text("follow_key"),
  },
  (t) => [index("artists_sort_idx").on(t.sort), index("artists_follow_key_idx").on(t.followKey)],
);

export const genres = sqliteTable(
  "genres",
  {
    ...keyedNameColumns(),
  },
  (t) => [index("genres_sort_idx").on(t.sort)],
);

export const folders = sqliteTable("folders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  path: text("path").notNull().unique(),
  name: text("name").notNull(),
});

/** Palette colours as `#rrggbb`; any may be missing. */
export interface ArtworkPalette {
  readonly dominant?: string;
  readonly vibrant?: string;
  readonly darkVibrant?: string;
  readonly lightVibrant?: string;
  readonly muted?: string;
  readonly darkMuted?: string;
  readonly lightMuted?: string;
}

/** Embedded artwork, stored once per unique image (identified by a hash of its bytes). */
export const artwork = sqliteTable("artwork", {
  hash: text("hash").primaryKey(),
  path: text("path").notNull(),
  thumbPath: text("thumb_path").notNull(),
  palette: text("palette", { mode: "json" }).$type<ArtworkPalette>().notNull(),
});

export const albums = sqliteTable(
  "albums",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** Core album key: title + album artist. */
    key: text("key").notNull().unique(),
    title: text("title").notNull(),
    titleSort: text("title_sort").notNull(),
    /** The primary album artist: the first one [albumArtistCredit] names (see `albumArtists`). */
    albumArtistId: integer("album_artist_id")
      .notNull()
      .references(() => artists.id),
    /** The album artist credit as written ("Ariana Grande, Social House"), which rows show. */
    albumArtistCredit: text("album_artist_credit").notNull().default(""),
    /**
     * The album artist credits a multi-value tag gave, as a JSON array; null for
     * a single one, [albumArtistCredit] (see `storedCredits`).
     */
    albumArtistCredits: text("album_artist_credits"),
    year: integer("year"),
    artworkHash: text("artwork_hash").references(() => artwork.hash),
    compilation: integer("compilation", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [
    index("albums_title_sort_idx").on(t.titleSort),
    index("albums_album_artist_idx").on(t.albumArtistId),
  ],
);

export const tracks = sqliteTable(
  "tracks",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /**
     * The file: the track's identity on this phone (see the spec); moved files
     * are matched by Core's reconciliation. Null for a missing song (one the
     * Wave account has and this phone has no file for), which can't be played
     * from a file.
     */
    path: text("path").unique(),
    /**
     * What makes it the same song on another phone (Core's `recordingKey`),
     * computed whenever the file is saved. Null only from the update that
     * brought it in until the store keys the Library (`keyRecordings`).
     */
    recordingKey: text("recording_key"),
    /** The YouTube video id of a song downloaded from YouTube Music; null for any other. */
    videoId: text("video_id"),
    /**
     * What kind of video [videoId] is (Core's `VideoType`): the song's audio track (`song`), an
     * official music video (`omv`) or a user upload (`ugc`), as YouTube Music said when it was
     * downloaded; `video` for a music video downloaded before Wave kept the kind, inferred once
     * (`0092_video_type`, Core's `inferredTrackVideoType`). Null when nothing says. Never synced.
     */
    videoType: text("video_type", { enum: ["song", "omv", "ugc", "video"] }),
    folderId: integer("folder_id")
      .notNull()
      .references(() => folders.id),
    fileName: text("file_name").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    modifiedAt: integer("modified_at").notNull(),
    title: text("title").notNull(),
    titleSort: text("title_sort").notNull(),
    /** Core recording-title key; null only until the upgrade backfill. */
    matchTitle: text("match_title"),
    /** The primary artist: the first one [artistCredit] names (see `trackArtists`). */
    artistId: integer("artist_id")
      .notNull()
      .references(() => artists.id),
    /** The artist credit as written ("Ariana Grande, Doja Cat"), which rows show. */
    artistCredit: text("artist_credit").notNull().default(""),
    /**
     * The artist credits a multi-value tag gave ("Ariana Grande", "Social
     * House"), as a JSON array; null for a single one, [artistCredit] (see
     * `storedCredits`). Each names its own artists.
     */
    artistCredits: text("artist_credits"),
    albumId: integer("album_id")
      .notNull()
      .references(() => albums.id),
    /** The genre the Library files the song under: its genre tag's first value. */
    genreId: integer("genre_id").references(() => genres.id),
    /**
     * Every value of a multi-value genre tag ("Metalcore", "Electronic"), as
     * a JSON array; null for one or none (see `storedGenres`). Only Genre
     * mixes read them.
     */
    genres: text("genres"),
    releaseDate: text("release_date"),
    year: integer("year"),
    trackNumber: integer("track_number"),
    trackTotal: integer("track_total"),
    discNumber: integer("disc_number"),
    discTotal: integer("disc_total"),
    durationMs: integer("duration_ms").notNull(),
    sampleRate: integer("sample_rate"),
    bitrateKbps: integer("bitrate_kbps"),
    artworkHash: text("artwork_hash").references(() => artwork.hash),
    /**
     * Whether the song has lyrics, in its tags or a sidecar `.lrc`: the
     * whole-Library lyrics and genre run skips songs that have them and a genre.
     */
    hasLyrics: integer("has_lyrics", { mode: "boolean" }).notNull().default(false),
    /**
     * Whether the song is explicit, as its file's advisory tag says (Core's
     * `explicitFromAdvisory`): unknown when it has none.
     */
    explicit: text("explicit", { enum: ["explicit", "clean", "unknown"] })
      .notNull()
      .default("unknown"),
    /**
     * For a music video downloaded as a song (a YouTube Music video, no album): "notFound" once
     * Deezer answered it doesn't have its album, so Fix Song asks no more (Core's
     * `videoAlbumNotFound`); null when not asked yet or the lookup failed. Never synced.
     */
    videoAlbumLookup: text("video_album_lookup", { enum: ["notFound"] }),
    /**
     * What the file's ReplayGain or R128 tags say, for Normalize Volume (Core's
     * `gainTags`): gains at -14 LUFS, peaks on a 0–1 full-scale range; null
     * where it says nothing. Read again with the rest of its tags; never
     * written to the file, never synced.
     */
    tagTrackGain: real("tag_track_gain"),
    tagTrackPeak: real("tag_track_peak"),
    tagAlbumGain: real("tag_album_gain"),
    tagAlbumPeak: real("tag_album_peak"),
    /**
     * The file's ISRC tag (Core's `isrcFromTag`), read again with the rest of
     * its tags: DJ's moods look the song up by it. Never written, never synced.
     */
    isrc: text("isrc"),
    /**
     * Normalize Volume: Wave's measurement of a file without tags, its
     * integrated loudness (ITU-R BS.1770, LUFS) and sample peak (0–1), with
     * the size and modified time of the file it was made of. The size and time
     * without a loudness: the file couldn't be measured. A save that sees the
     * file change clears all four (`saveBatch`); the scan's re-read sentinel
     * (`modified_at = 0`) leaves them. Local only, never synced.
     */
    measuredLoudness: real("measured_loudness"),
    measuredPeak: real("measured_peak"),
    measuredSizeBytes: integer("measured_size_bytes"),
    measuredModifiedAt: integer("measured_modified_at"),
    /** When the file first entered the library (drives Recently Added). */
    addedAt: integer("added_at").notNull(),
    /** When a scan last saw the file. */
    scannedAt: integer("scanned_at").notNull(),
  },
  (t) => [
    index("tracks_title_sort_idx").on(t.titleSort),
    index("tracks_match_title_idx").on(t.matchTitle),
    index("tracks_artist_idx").on(t.artistId),
    index("tracks_album_idx").on(t.albumId),
    index("tracks_genre_idx").on(t.genreId),
    index("tracks_folder_idx").on(t.folderId),
    index("tracks_recording_key_idx").on(t.recordingKey),
    index("tracks_video_idx").on(t.videoId),
  ],
);

/** One artist of a credit, at its place in credit order (0 is the primary artist). */
const creditArtistColumns = () => ({
  artistId: integer("artist_id")
    .notNull()
    .references(() => artists.id),
  position: integer("position").notNull(),
});

/**
 * Every artist a track's credit names (Core's `creditSplitter`), in credit
 * order: position 0 is the primary artist (`tracks.artist_id`).
 */
export const trackArtists = sqliteTable(
  "track_artists",
  {
    trackId: integer("track_id")
      .notNull()
      .references(() => tracks.id, { onDelete: "cascade" }),
    ...creditArtistColumns(),
  },
  (t) => [
    primaryKey({ columns: [t.trackId, t.position] }),
    index("track_artists_artist_idx").on(t.artistId),
  ],
);

/**
 * Songs (#2468; `songs.ts`): the identity plays point at (`play_events.song_id`), with the
 * credit it shows from its best source (`credit_source`: Core's `SongCreditSource`).
 */
export const songs = sqliteTable(
  "songs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    creditSource: text("credit_source", { enum: ["file", "stream", "play"] }).notNull(),
    title: text("title").notNull(),
    artist: text("artist").notNull(),
    album: text("album"),
    albumArtist: text("album_artist"),
    /** Core's `albumKey` of its album, when known: a deleted file's plays follow it back. */
    albumKey: text("album_key"),
    /** Its first known length. */
    durationMs: integer("duration_ms"),
    artworkHash: text("artwork_hash"),
    artworkUrl: text("artwork_url"),
  },
  (t) => [
    index("songs_album_key_idx")
      .on(t.albumKey)
      .where(sql`${t.albumKey} IS NOT NULL`),
    // The streamed songs, whose credit Core's resolver works out (`resolvesCredits`).
    index("songs_stream_idx")
      .on(t.id)
      .where(sql`${t.creditSource} = 'stream'`),
  ],
);

/** What finds a song (Core's `songAliases`: `t:`, `v:`, `k:`, `r:`, `c:`), many per song. */
export const songAliases = sqliteTable(
  "song_aliases",
  {
    alias: text("alias").notNull(),
    songId: integer("song_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.alias, t.songId] }),
    index("song_aliases_song_idx").on(t.songId),
  ],
);

/** The artists a song's credit names, in credit order, by artist key (`artists.key`). */
export const songArtists = sqliteTable(
  "song_artists",
  {
    songId: integer("song_id").notNull(),
    position: integer("position").notNull(),
    artistKey: text("artist_key").notNull(),
    name: text("name").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.songId, t.position] }),
    index("song_artists_key_idx").on(t.artistKey),
  ],
);

/**
 * Every Library file each song has had, by track id: a deleted file's row stays while it has
 * plays, so a play moved to that file id (a pull, an import) finds its song. A song's current
 * file is one of its rows still in `tracks` (`songFileSql`).
 */
export const songFiles = sqliteTable(
  "song_files",
  {
    trackId: integer("track_id").primaryKey(),
    songId: integer("song_id").notNull(),
  },
  (t) => [index("song_files_song_idx").on(t.songId)],
);

/**
 * Every artist an album's album artist credit names, in credit order: the
 * album is filed under position 0 (`albums.album_artist_id`) and appears on
 * the others' pages.
 */
export const albumArtists = sqliteTable(
  "album_artists",
  {
    albumId: integer("album_id")
      .notNull()
      .references(() => albums.id, { onDelete: "cascade" }),
    ...creditArtistColumns(),
  },
  (t) => [
    primaryKey({ columns: [t.albumId, t.position] }),
    index("album_artists_artist_idx").on(t.artistId),
  ],
);

/**
 * Artist photos downloaded from an online service, and lookups that found
 * none: one row per artist key (`artists.key`), kept until maintenance reclaims an absent artist's old photo.
 */
export const artistPhotos = sqliteTable("artist_photos", {
  artistKey: text("artist_key").primaryKey(),
  /** Core's `ArtistPhotoOutcome`. */
  outcome: text("outcome", { enum: ["found", "unmatched", "failed"] }).notNull(),
  /** When the lookup was made (Core's `artistPhotoLookups` decides when to retry a miss). */
  checkedAt: integer("checked_at").notNull(),
  /** The large photo (artist page); set when `found`. */
  path: text("path"),
  /** The thumbnail (lists, menus); set when `found`. */
  thumbPath: text("thumb_path"),
});

/**
 * The artist page's YT Music section (docs/spec.md, "YT Music"): the last
 * answer YouTube Music gave for each artist, by artist key (a Library
 * artist's `identityKey`, or `yt:<browse id>` for a YouTube Music artist
 * page). Core's `ytArtistSectionView` and `ytArtistPageView` decide how long
 * it's shown without asking again.
 */
export const ytArtists = sqliteTable("yt_artists", {
  artistKey: text("artist_key").primaryKey(),
  /** Core's `YtArtistSaved` outcome. */
  outcome: text("outcome", { enum: ["found", "unmatched"] }).notNull(),
  /** When YouTube Music answered (ms since the epoch). */
  checkedAt: integer("checked_at").notNull(),
  /** The matched artist's YouTube Music browse id (`UC…`); set when `found`. */
  browseId: text("browse_id"),
  /**
   * Their page as JSON (Core's `YtArtistPage`: top songs, every song of theirs, albums,
   * singles); set when `found`.
   */
  page: text("page"),
});

/** Folders Wave indexes. */
export const scanRoots = sqliteTable("scan_roots", {
  path: text("path").primaryKey(),
  addedAt: integer("added_at").notNull(),
  /** Added by Wave on first launch (the shared Music folder) rather than picked by the owner. */
  isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
  /** When a full scan of this root last finished; null until the first one does. */
  lastScannedAt: integer("last_scanned_at"),
});

/** Folders under a scan root that Wave ignores. */
export const excludedFolders = sqliteTable("excluded_folders", {
  path: text("path").primaryKey(),
  addedAt: integer("added_at").notNull(),
});

/**
 * Voice notes and recordings a scan left out of the Library (Core's
 * `isVoiceNoteOrRecording`), with the size and date it found, so the next
 * scan passes over them unread. This phone only, never synced.
 */
export const skippedFiles = sqliteTable("skipped_files", {
  path: text("path").primaryKey(),
  sizeBytes: integer("size_bytes").notNull(),
  modifiedAt: integer("modified_at").notNull(),
});

/** The queue and position restored (paused) on launch. A single row, id 1. */
export const savedPlayback = sqliteTable("playback_state", {
  id: integer("id").primaryKey(),
  /** Core's `QueueState` as JSON; entries hold track ids. */
  queue: text("queue").notNull(),
  queueIndex: integer("queue_index"),
  /** Context, shuffle, repeat and key counter; separate from the entry JSON. */
  metadata: text("queue_metadata"),
  /** Where the current entry was, last time it was saved. */
  positionMs: integer("position_ms").notNull().default(0),
  updatedAt: integer("updated_at").notNull(),
});

/**
 * The details of the saved queue's songs the Library hasn't (YT Music and unsearched ones), a row
 * each, as the app keeps them (JSON). A song that left the queue may stay a save longer.
 */
export const queueSongs = sqliteTable("queue_songs", {
  trackId: text("track_id").primaryKey(),
  details: text("details").notNull(),
});

/**
 * The texts of the recent searches, as Core's `rememberRecent` keeps them; the newest has the
 * latest time. `openedResults` holds the list's other rows.
 */
export const recentSearches = sqliteTable("recent_searches", {
  query: text("query").primaryKey(),
  searchedAt: integer("searched_at").notNull(),
});

/**
 * The artists, albums and songs opened from Search, the recent searches' other rows (#2662): each
 * is Core's `OpenedResult` as JSON and when it was opened. A table of its own, so a Wave from before
 * it, which rewrites `recentSearches` whole, still reads its texts and leaves these alone.
 */
export const openedResults = sqliteTable("opened_results", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  result: text("result").notNull(),
  openedAt: integer("opened_at").notNull(),
});

/**
 * Recognized songs: Recognize's matches on this phone, never synced (docs/spec.md, "Recognize").
 * Each is Core's `writeRecognizeMatch` text, when it arrived, and the Library song it resolved
 * to, for its cover; no foreign key, since the match outlives the song.
 */
export const recognizedSongs = sqliteTable(
  "recognized_songs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    recognizedAt: integer("recognized_at").notNull(),
    match: text("match").notNull(),
    trackId: integer("track_id"),
  },
  (t) => [index("recognized_songs_recognized_at_idx").on(t.recognizedAt)],
);

/**
 * This install. A single row, id 1: its phone id, random, made by the
 * migration that brought Wave accounts in (or the first launch's), never changed.
 */
export const phone = sqliteTable("phone", {
  id: integer("id").primaryKey(),
  phoneId: text("phone_id").notNull(),
});

/** This install's phone id (`phone`), as SQL: rows changed here are stamped with it. */
export const thisPhoneId = (): SQL<string> => sql<string>`(SELECT phone_id FROM phone)`;

/** A new id for a synced row, the same on every phone it goes to: 32 random hex digits, from SQLite. */
const newSyncId = (): SQL<string> => sql<string>`lower(hex(randomblob(16)))`;

/**
 * What every synced row of the Wave account records (Core's `SyncRow`): when
 * it last changed, by the clock of the phone that changed it, and which phone
 * that was (this one unless it came from the account). Removing the row
 * leaves it as a tombstone (`deleted`), which the Library never shows.
 */
const changeStamp = () => ({
  changedAt: integer("changed_at").notNull(),
  phoneId: text("phone_id").notNull().$defaultFn(thisPhoneId),
  deleted: integer("deleted", { mode: "boolean" }).notNull().default(false),
  ...pushedFlag(),
});

/**
 * Whether the row's last change is on the Wave account: false from a change
 * made on this phone until a push takes it (`db/sync.ts`); true for a change
 * that came from the account.
 */
const pushedFlag = () => ({
  pushed: integer("pushed", { mode: "boolean" }).notNull().default(false),
});

/** Playlists the owner made; a deleted one is a tombstone (`deleted`). */
export const playlists = sqliteTable(
  "playlists",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** The playlist's id on every phone, made on the phone that created it. */
    syncId: text("sync_id").notNull().unique().$defaultFn(newSyncId),
    name: text("name").notNull(),
    createdAt: integer("created_at").notNull(),
    /** When the name or the items last changed. */
    updatedAt: integer("updated_at").notNull(),
    /**
     * The image the owner gave the playlist, square, shown in place of its
     * mosaic (`imageThumbPath` in lists, and `catalog/artworkUri.ts` picks the
     * file by the size shown). Files in Wave's own storage; they stay
     * on this phone, so setting one isn't a change (no stamp, never synced).
     */
    imagePath: text("image_path"),
    imageThumbPath: text("image_thumb_path"),
    /**
     * The photo the image was framed from, kept for Adjust Image, and the
     * framing (Core's `framingText`); null for an image saved before
     * originals were kept, which is its own original.
     */
    imageOriginalPath: text("image_original_path"),
    imageFraming: text("image_framing"),
    /** When the name changed or the playlist was created or deleted (its entries have their own). */
    ...changeStamp(),
  },
  (t) => [
    index("playlists_changed_at_idx").on(t.changedAt),
    index("playlists_pushed_idx").on(t.pushed),
  ],
);

/** Whether the entry [ytSong] holds is an unsearched song, as Core's `writePlaylistEntrySong` marks it. */
export const unsearchedSongIn = (ytSong: AnySQLiteColumn): SQL =>
  sql`(CASE WHEN json_valid(${ytSong})
  THEN json_type(${ytSong}, '$.unsearched') = 'true' END IS 1)`;

/**
 * The title of the unsearched song [ytSong] holds; null for any other entry.
 * `playlist_items_unsearched_title_idx` indexes it, so settling a song finds
 * the entries holding it without reading every playlist's.
 */
export const unsearchedTitleIn = (ytSong: AnySQLiteColumn): SQL =>
  sql`CASE WHEN ${unsearchedSongIn(ytSong)}
  THEN json_extract(${ytSong}, '$.title') END`;

/**
 * The video id of the YT Music song [ytSong] holds; null for one that isn't
 * JSON. `playlist_items_video_idx` indexes it for the entries that hold a
 * song, so queries must write it exactly so.
 */
export const videoIdIn = (ytSong: AnySQLiteColumn): SQL =>
  sql`CASE WHEN json_valid(${ytSong})
  THEN json_extract(${ytSong}, '$.videoId') END`;

/** Indexed title for unsearched and unavailable entries a download job can still hold. */
export const listedTitleIn = (ytSong: AnySQLiteColumn): SQL =>
  sql`CASE WHEN json_valid(${ytSong})
  THEN CASE WHEN json_extract(${ytSong}, '$.videoId') IS NULL
  THEN json_extract(${ytSong}, '$.title') END END`;

/**
 * A playlist's entries, ordered by `order_key` (Core's `orderKeyBetween`),
 * then `sync_id` for the entries two phones gave one key (Core's
 * `compareOrderKeys`): each a Library track (`track_id`) or a YT Music song
 * the Library doesn't have (`yt_song`, Core's `writePlaylistYtSong`), never
 * both. A removed entry is a tombstone (`deleted`). Entries go with their
 * playlist. Each entry points at its song (`song_id`, #2475), and plays its
 * file, else its stream, else a search. A track leaving the Library doesn't
 * take its entries: they play another file of their song, or become the entry
 * a song without a file is (Core's `leavingSongEntry`), or the store deletes
 * them where they leave with it (`deleteTracks`).
 */
export const playlistItems = sqliteTable(
  "playlist_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** The entry's id on every phone, made on the phone that added it. */
    syncId: text("sync_id").notNull().unique().$defaultFn(newSyncId),
    playlistId: integer("playlist_id")
      .notNull()
      .references(() => playlists.id, { onDelete: "cascade" }),
    trackId: integer("track_id").references(() => tracks.id),
    ytSong: text("yt_song"),
    removedAt: integer("removed_at"),
    /** When Restore or Undo last brought the entry back (Core's `SyncEntryRow`). */
    restoredAt: integer("restored_at"),
    /** The account that added the entry, as the service records it (an entry's `addedBy`). */
    addedBy: text("added_by"),
    /**
     * A collaborative playlist's Library entry as the account holds it (JSON: its recording
     * key `songId` and Core's `LibraryEntryFields`), kept so the entry goes up as it came
     * whether this device plays it from a Track, a stream or an unsearched song. Null for
     * every other entry.
     */
    libraryEntry: text("library_entry"),
    /**
     * The stored song's match title (Core's `recordingMatchTitle`, `storedMatchTitle`), so a
     * download's link reads only the entries its songs can be (#1661). Null for a Library entry
     * and for one not keyed yet (`keyPlaylistMatchTitles`); a trigger clears it when `yt_song`
     * takes another title without it. Stays on this phone.
     */
    matchTitle: text("match_title"),
    /**
     * The song the entry is (`songs`, #2475; `playlistItemSongs.ts`): its identity here, which
     * `track_id` or `yt_song` plays (its file, else its stream, else a search) and which follows
     * a merge. Stays on this phone; null only until linked.
     */
    songId: integer("song_id"),
    orderKey: text("order_key").notNull(),
    addedAt: integer("added_at").notNull(),
    ...changeStamp(),
  },
  (t) => [
    index("playlist_items_playlist_order_idx").on(t.playlistId, t.orderKey, t.syncId),
    index("playlist_items_track_idx").on(t.trackId),
    index("playlist_items_song_idx").on(t.songId),
    index("playlist_items_changed_at_idx").on(t.changedAt),
    index("playlist_items_pushed_idx").on(t.pushed),
    index("playlist_items_unsearched_title_idx").on(unsearchedTitleIn(t.ytSong)),
    index("playlist_items_listed_title_idx").on(listedTitleIn(t.ytSong), t.deleted, t.playlistId),
    index("playlist_items_video_idx")
      .on(videoIdIn(t.ytSong), t.deleted, t.playlistId)
      .where(sql`${t.ytSong} IS NOT NULL`),
    index("playlist_items_match_title_idx")
      .on(t.matchTitle)
      .where(sql`${t.ytSong} IS NOT NULL`),
    check("playlist_items_one_song", sql`(${t.trackId} IS NULL) <> (${t.ytSong} IS NULL)`),
  ],
);

/**
 * The runs of playlist items still to link to their songs, in order (`waitingItems.ts`), so
 * linking them a few at a time gives what linking them at once does. Empty once all have one.
 */
export const playlistLinkRuns = sqliteTable("playlist_link_runs", {
  /** The run's last item: it holds those without a song from the run before it up to this one. */
  lastItemId: integer("last_item_id").primaryKey(),
  /** Fixed after others were: an item whose video a song took since takes that song. */
  late: integer("late", { mode: "boolean" }).notNull().default(false),
  /** Songs merged by a link out of turn, still to announce. */
  merged: integer("merged", { mode: "boolean" }).notNull().default(false),
});

/** Playlist Timeline actions. Older Graveyard rows are represented as incomplete legacy actions. */
export const playlistTimelineActions = sqliteTable(
  "playlist_timeline_actions",
  {
    id: text("id").primaryKey().$defaultFn(newSyncId),
    playlistId: integer("playlist_id")
      .notNull()
      .references(() => playlists.id, { onDelete: "cascade" }),
    sequence: integer("sequence").notNull(),
    at: integer("at").notNull(),
    kind: text("kind", {
      enum: ["baseline", "add", "remove", "recover", "move", "legacy"],
    }).notNull(),
    authorId: text("author_id"),
    complete: integer("complete", { mode: "boolean" }).notNull().default(true),
    /** This immutable action has been accepted by the sync service. */
    pushed: integer("pushed", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [
    index("playlist_timeline_actions_playlist_at_idx").on(t.playlistId, t.at),
    index("playlist_timeline_actions_sequence_idx").on(t.playlistId, t.sequence),
  ],
);

/** Immutable ordered sides of a timeline action; song_json is a self-contained display record. */
export const playlistTimelineItems = sqliteTable(
  "playlist_timeline_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    actionId: text("action_id")
      .notNull()
      .references(() => playlistTimelineActions.id, { onDelete: "cascade" }),
    side: text("side", { enum: ["before", "after"] }).notNull(),
    position: integer("position").notNull(),
    entrySyncId: text("entry_sync_id").notNull(),
    songJson: text("song_json").notNull(),
  },
  (t) => [index("playlist_timeline_items_action_side_idx").on(t.actionId, t.side, t.position)],
);

/** Hiding history is reversible and scoped to the signed-in viewer across that viewer's devices. */
export const playlistTimelineHidden = sqliteTable(
  "playlist_timeline_hidden",
  {
    playlistSyncId: text("playlist_sync_id").notNull(),
    actionId: text("action_id")
      .notNull()
      .references(() => playlistTimelineActions.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    hiddenAt: integer("hidden_at").notNull(),
    hidden: integer("hidden", { mode: "boolean" }).notNull().default(true),
    changedAt: integer("changed_at").notNull().default(0),
    phoneId: text("phone_id").notNull().default(""),
    pushed: integer("pushed", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.playlistSyncId, t.actionId, t.accountId] })],
);

/** Last immutable Playlist Timeline action applied for each playlist sync id. */
export const playlistTimelineCursors = sqliteTable("playlist_timeline_cursors", {
  playlistSyncId: text("playlist_sync_id").primaryKey(),
  cursor: text("cursor").notNull().default("0"),
});

/**
 * A counter per playlist that SQLite triggers (migration 0022) raise on every
 * write to its entries that can change its mosaic or totals: an entry added,
 * removed, moved, linked to a Library song, pulled from the Wave account, or
 * gone with its song. Row 0 is the Library's: raised when a track's length or
 * album, an album's cover or a cover's files change. Library › Playlists
 * works out again only the playlists whose counter (or the Library's) moved
 * since it last read them (`db/playlists.ts`). Row -1 is no counter: it
 * keeps the entries' revision the last whole-Library link left (a scan's,
 * `markPlaylistsLinked`). Never synced.
 */
export const playlistRevisions = sqliteTable("playlist_revisions", {
  /**
   * A playlist's id, 0 for the Library's tracks, albums and covers, or -1 for the entries'
   * revision the last whole-Library link saw (`playlists.ts`, `LINKED_REVISION`). No foreign key.
   */
  playlistId: integer("playlist_id").primaryKey(),
  revision: integer("revision").notNull().default(0),
});

/** Local recommendation adjustments. Never a source of global taste or graph learning. */
export const playlistRecommendationFeedback = sqliteTable(
  "playlist_recommendation_feedback",
  {
    playlistId: integer("playlist_id")
      .notNull()
      .references(() => playlists.id, { onDelete: "cascade" }),
    offerKey: text("offer_key").notNull(),
    track: text("track", { mode: "json" }).$type<PlaylistRecommendationTrack>().notNull(),
    value: integer("value").$type<-1 | 1>().notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.playlistId, t.offerKey] }),
    check("playlist_feedback_value", sql`${t.value} IN (-1, 1)`),
  ],
);

/**
 * Starred songs (#2473; `stars.ts`): a favorite stars a song (`songs`), so deleting or
 * downloading again its file never changes it. An unstarred one is a tombstone (`deleted`).
 * `sync_id` is the id the Wave account holds the star under (Core's `starWireId`), as last
 * pushed or pulled.
 */
export const songStars = sqliteTable(
  "song_stars",
  {
    songId: integer("song_id").primaryKey(),
    /** When the song was starred (the Favorites list is newest first). */
    addedAt: integer("added_at").notNull(),
    ...changeStamp(),
    syncId: text("sync_id"),
  },
  (t) => [
    index("song_stars_added_at_idx").on(t.addedAt),
    index("song_stars_changed_at_idx").on(t.changedAt),
    index("song_stars_pushed_idx").on(t.pushed),
    index("song_stars_sync_id_idx").on(t.syncId),
  ],
);

/**
 * The Library files of starred songs (a view over `song_stars`, `song_files` and `tracks`):
 * a file is starred when its song is. Read only; stars are written to `song_stars`.
 */
export const favorites = sqliteView("favorites", {
  trackId: integer("track_id").notNull(),
  songId: integer("song_id").notNull(),
  addedAt: integer("added_at").notNull(),
  changedAt: integer("changed_at").notNull(),
  phoneId: text("phone_id").notNull(),
  deleted: integer("deleted", { mode: "boolean" }).notNull(),
  pushed: integer("pushed", { mode: "boolean" }).notNull(),
}).existing();

/**
 * When each synced preference (a setting the Wave account keeps, by its
 * key-value store key) last changed and on which phone. The values stay in
 * the key-value store.
 */
export const preferenceChanges = sqliteTable("preference_changes", {
  key: text("key").primaryKey(),
  changedAt: integer("changed_at").notNull(),
  phoneId: text("phone_id").notNull().$defaultFn(thisPhoneId),
  ...pushedFlag(),
});

/**
 * When each saved Look (by its id) last changed here or on the account, on which phone, and
 * whether it was deleted: a deleted one stays as a tombstone. The Looks themselves stay in the
 * key-value store, as the app keeps them. `published`: whether the account has the Look
 * published, as last pushed or pulled; a push that the publishing limit refuses unpublishes only
 * the Looks it would have published.
 */
export const lookChanges = sqliteTable("look_changes", {
  id: text("id").primaryKey(),
  changedAt: integer("changed_at").notNull(),
  phoneId: text("phone_id").notNull().$defaultFn(thisPhoneId),
  deleted: integer("deleted", { mode: "boolean" }).notNull().default(false),
  ...pushedFlag(),
  published: integer("published", { mode: "boolean" }).notNull().default(false),
});

/**
 * The Wave account's songs as this phone knows them (Core's `SyncSong`, by
 * recording key), the songs it has no Track for included: what was last
 * pulled or pushed, and what this phone's own song with the key was then
 * (`local`, Core's `planSongSync`). A song changed here waits with `pushed`
 * false. Emptied when a sign-in joins an account.
 */
export const accountSongs = sqliteTable(
  "account_songs",
  {
    recordingKey: text("recording_key").primaryKey(),
    /** Core's `SyncSongFields` as JSON; null for a removed song (a tombstone). */
    song: text("song"),
    changedAt: integer("changed_at").notNull(),
    phoneId: text("phone_id").notNull(),
    deleted: integer("deleted", { mode: "boolean" }).notNull().default(false),
    ...pushedFlag(),
    /** Opaque (Core's `planSongSync`); null while this phone has no file with the key. */
    local: text("local"),
  },
  (t) => [index("account_songs_pushed_idx").on(t.pushed)],
);

/**
 * Rows the Wave account sent that this phone can't place yet: a star, an
 * entry or a play of a song it has no Track for (`song_key`), or an entry of
 * a playlist that hasn't come yet (`playlist_key`). Each is applied once
 * what it waits for is in the Library, and a newer change of the same row
 * replaces it. Emptied when a sign-in joins an account.
 */
export const syncPending = sqliteTable(
  "sync_pending",
  {
    /** The wire table: `playlistEntries`, `favorites` or `plays`. */
    kind: text("kind").notNull(),
    id: text("id").notNull(),
    songKey: text("song_key"),
    playlistKey: text("playlist_key"),
    /** The row as the account sent it (JSON). */
    row: text("row").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.kind, t.id] }),
    index("sync_pending_song_idx").on(t.songKey),
    index("sync_pending_playlist_idx").on(t.playlistKey),
  ],
);

/**
 * Removals made here whose rows the Library no longer has, waiting to go up
 * as tombstones (Core's `songsLeaving`): the star and playlist entries of a
 * song removed from the Library (Remove from Library, Delete), and the star
 * of a retagged song's old recording key. Each leaves once a push takes it.
 * Emptied when a sign-in joins an account.
 */
export const syncRemovals = sqliteTable(
  "sync_removals",
  {
    /** The wire table: `favorites` or `playlistEntries`. */
    kind: text("kind").notNull(),
    /** The row's id on the account (a star's recording key, an entry's sync id). */
    id: text("id").notNull(),
    changedAt: integer("changed_at").notNull(),
    phoneId: text("phone_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.kind, t.id] })],
);

/**
 * The collaborative playlists of the account signed in (docs/spec.md, "Collaborative
 * playlists"), as its account pull last stated them: by the playlist's sync id, whether the
 * account owns it, its members, and for a member's playlist its own pull's cursor. A member's
 * playlist syncs through the collaboration routes and never with the account's own push.
 * Emptied when the device signs out.
 */
export const collaborations = sqliteTable("collaborations", {
  playlistSyncId: text("playlist_sync_id").primaryKey(),
  owned: integer("owned", { mode: "boolean" }).notNull(),
  ownerAccountId: text("owner_account_id"),
  /** The members (JSON, Core's `CollaborationMember`s), the owner first. */
  members: text("members").notNull(),
  /** The cursor of the playlist's own pull (a member's); null to pull it from the start. */
  cursor: text("cursor"),
  /** A pull brought a change this device didn't make, and the playlist wasn't opened since. */
  unseen: integer("unseen", { mode: "boolean" }).notNull().default(false),
  /** Unused since the invite link went (#1979); kept so the table needs no migration. */
  inviteUrl: text("invite_url"),
  inviteExpiresAt: integer("invite_expires_at"),
});

/**
 * The invites to collaborative playlists the account received and hasn't answered, as its last
 * sync cycle pulled them (`GET /v1/invites`), by the playlist's sync id: each one's JSON (Core's
 * `PlaylistInvite`, its playlist's preview included). Replaced wholesale on each pull; emptied
 * when the device signs out.
 */
export const receivedInvites = sqliteTable("received_invites", {
  playlistSyncId: text("playlist_sync_id").primaryKey(),
  invite: text("invite").notNull(),
  createdAt: integer("created_at").notNull(),
});

/**
 * Playlists that became the member's private copy when their membership ended, until the
 * page has said so once. This device only.
 */
export const privateCopyNotices = sqliteTable("private_copy_notices", {
  playlistId: integer("playlist_id")
    .primaryKey()
    .references(() => playlists.id, { onDelete: "cascade" }),
});

/**
 * Collaborative playlists deleted here whose toast still offers Undo (`playlistDeletion.ts`):
 * hidden as deleted (`playlists.deleted`), with nothing of them sent, until the delete is
 * confirmed. This device only.
 */
export const heldPlaylistDeletes = sqliteTable("held_playlist_deletes", {
  playlistId: integer("playlist_id")
    .primaryKey()
    .references(() => playlists.id, { onDelete: "cascade" }),
});

/**
 * The images taken off playlists whose toast still offers Undo (`playlistImages.ts`), as
 * `playlists` had them: their files go once it doesn't. A row outlives Wave closing, so the next
 * start deletes them. This device only.
 */
export const removedPlaylistImages = sqliteTable("removed_playlist_images", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  playlistId: integer("playlist_id").notNull(),
  imagePath: text("image_path"),
  imageThumbPath: text("image_thumb_path"),
  imageOriginalPath: text("image_original_path"),
  imageFraming: text("image_framing"),
});

/** Where syncing with the Wave account stands. A single row, id 1. */
export const syncState = sqliteTable("sync_state", {
  id: integer("id").primaryKey(),
  /** The account this phone's Library is joined with (its email); null while not joined. */
  account: text("account"),
  /** The service's cursor after the last page pulled; null to pull everything. */
  cursor: text("cursor"),
});

/** One row (id 1): how far a sync went over the song list (`songListRevision.ts`). */
export const songListState = sqliteTable("song_list_state", {
  id: integer("id").primaryKey(),
  /** Raised by triggers on every write that can change what going over the song list finds. */
  revision: integer("revision").notNull().default(0),
  /** The revision, and the Wave version, the last sync that finished it began at; null: owed one. */
  settled: text("settled"),
});

/**
 * One row per time a track started playing (Core's `PlayEvent`). Append-only:
 * a row is written when the play starts and updated until it ends, never
 * aggregated away. A play identifies a Library track, a video, or a synced
 * recording whose Library song hasn't arrived yet.
 * `track_id` has no foreign key on purpose, so history
 * outlives a deleted file (track ids are never reused: AUTOINCREMENT).
 */
export const playEvents = sqliteTable(
  "play_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    trackId: integer("track_id"),
    videoId: text("video_id"),
    /** Queue metadata captured at start, for streamed history playback and menus. */
    streamedSong: text("streamed_song", { mode: "json" }).$type<YtAlbumSong>(),
    startedAt: integer("started_at").notNull(),
    /** Display metadata captured at playback start; never changed by a progress update. */
    snapshot: text("snapshot", { mode: "json" }).$type<PlaySnapshot>(),
    listenedMs: integer("listened_ms").notNull(),
    /** Null when the player never learnt the track's length. */
    durationMs: integer("duration_ms"),
    endReason: text("end_reason", {
      enum: ["completed", "skipped", "stopped", "interrupted"],
    }).notNull(),
    /** Core's counted-play rule (`isCountedPlay`: more than 15 s listened, or a short song played through). */
    counted: integer("counted", { mode: "boolean" }).notNull(),
    /** The play context (album, playlist, search…); null for Play Next / Add to Queue. */
    contextType: text("context_type"),
    contextId: text("context_id"),
    /** Where the play was started from (Core's `PlaySource`); plays from before v2 are `phone`. */
    source: text("source", { enum: ["phone", "auto", "desktop"] })
      .notNull()
      .default("phone"),
    /**
     * Where an imported play came from (`blackplayer`: BlackPlayer's track
     * stats, `db/blackPlayer.ts`; `streamed-counter`: recovered local plays); null for Wave's own plays.
     */
    importedFrom: text("imported_from", { enum: ["blackplayer", "streamed-counter"] }),
    /**
     * The song the play is of (`songs.ts`): every play has one once the store has linked it.
     * A play of a Library file takes its file's song (`song_files`) by trigger.
     */
    songId: integer("song_id"),
    /**
     * The song's recording key (Core's `recordingKey`), written when the play
     * is recorded, so the play keeps its song once the file is gone. Null for
     * plays of songs deleted before Wave kept it: those stay on this phone.
     */
    recordingKey: text("recording_key"),
    /**
     * The play's id on every phone: random for Wave's own plays, the same on
     * every phone for an imported one (Core's `blackPlayerPlayId`), the
     * account's for a pulled one. Null for an imported play until the store
     * keys it (`keyRecordings`), and for plays of songs deleted before Wave
     * kept recording keys.
     */
    syncId: text("sync_id").unique().$defaultFn(newSyncId),
    /**
     * The play going on now (at most one): it still changes, so it goes to
     * the Wave account only once it ends, or once a newer play starts.
     */
    ongoing: integer("ongoing", { mode: "boolean" }).notNull().default(false),
    /**
     * Whether the owner removed the play from Listening History: every total and list leaves it
     * out (`playRemovals.ts`). Triggers keep it as `play_removals` says; nothing else writes it,
     * but a pulled play's insert, whose removal may have come first.
     */
    removed: integer("removed", { mode: "boolean" }).notNull().default(false),
    ...pushedFlag(),
  },
  (t) => [
    check(
      "play_events_identity",
      sql`
      (${t.trackId} IS NOT NULL AND ${t.videoId} IS NULL) OR
      (${t.trackId} IS NULL AND (${t.videoId} IS NOT NULL OR
        (${t.recordingKey} IS NOT NULL AND ${t.snapshot} IS NOT NULL)))`,
    ),
    index("play_events_video_idx").on(t.videoId),
    index("play_events_track_idx").on(t.trackId),
    // A song's plays, in time: its totals' latest play, a day of its kept totals.
    index("play_events_song_idx").on(t.songId, t.startedAt),
    index("play_events_started_at_idx").on(t.startedAt),
    index("play_events_history_idx")
      .on(sql`${t.startedAt} DESC`, sql`${t.id} DESC`)
      .where(sql`${t.counted} = 1 AND ${t.importedFrom} IS NULL`),
    index("play_events_pushed_idx").on(t.pushed),
    // The ongoing play, which a play start ends (`recordPlay`).
    index("play_events_ongoing_idx")
      .on(t.ongoing)
      .where(sql`${t.ongoing} = 1`),
    // The plays with no song on this phone, which a sync looks for one for.
    index("play_events_detached_idx")
      .on(t.trackId, t.videoId)
      .where(sql`${t.trackId} IS NULL AND ${t.videoId} IS NULL`),
    // When each playlist was last played (the Playlists list's Recently Played).
    index("play_events_context_idx").on(t.contextType, t.contextId, t.startedAt, t.trackId),
  ],
);

/**
 * The plays the owner removed from Listening History (#2632), each by the play's id on every
 * phone (`play_events.sync_id`), so a play's own row is never deleted: plays are only ever added,
 * and a deleted one would come back at the next pull. A live row is a removal and an undone one
 * is a tombstone (`deleted`). A removal may be here before its play is.
 */
export const playRemovals = sqliteTable(
  "play_removals",
  {
    playId: text("play_id").primaryKey(),
    ...changeStamp(),
  },
  (t) => [index("play_removals_pushed_idx").on(t.pushed)],
);

/** Listening totals over a whole history, as `song_totals` keeps them. */
const listeningTotalsColumns = () => ({
  /** Every play event not removed, counted or not. */
  plays: integer("plays").notNull(),
  countedPlays: integer("counted_plays").notNull(),
  /** Time listened over every play, skipped and uncounted ones included. */
  listenedMs: integer("listened_ms").notNull(),
  /** Time listened over the counted plays (what Stats ranks by). */
  countedListenedMs: integer("counted_listened_ms").notNull(),
  /** When the latest play, counted or not, started. */
  lastPlayedAt: integer("last_played_at").notNull(),
  /** When the latest counted play started; null without one. */
  lastCountedAt: integer("last_counted_at"),
});

/**
 * Each song's listening over its whole history (#2471), kept by SQLite triggers on
 * `play_events` (migration `0086_songs`) as plays are recorded, linked, merged, imported,
 * pulled or edited, so Home reads all-time totals without summing every play: every play of the
 * song counts, from its files past and present, its streams and other phones. One row per song
 * with a play (no foreign key, as in `play_events`).
 */
export const songTotals = sqliteTable(
  "song_totals",
  {
    songId: integer("song_id").primaryKey(),
    ...listeningTotalsColumns(),
  },
  (t) => [
    index("song_totals_counted_idx").on(t.countedPlays, t.lastCountedAt),
    index("song_totals_last_played_idx").on(t.lastPlayedAt),
  ],
);

/**
 * The kept play totals (#1349, migration `0069_kept_play_totals`, which says
 * what each table holds and which triggers keep it). Read through raw SQL in
 * `keptPlayTotals.ts`; declared here so the schema matches the migrations.
 */
export const playedSongs = sqliteTable(
  "played_songs",
  {
    song: text("song").primaryKey(),
    trackId: integer("track_id"),
    videoId: text("video_id"),
    recordingKey: text("recording_key"),
    /** 0: its days and blocks owed; 1: its credits owed; 2: settled. */
    state: integer("state").notNull(),
    songTrack: integer("song_track"),
    online: integer("online").notNull().default(0),
    albumHint: text("album_hint"),
  },
  (t) => [
    index("played_songs_state_idx").on(t.state),
    index("played_songs_track_idx").on(t.trackId),
    index("played_songs_video_idx").on(t.videoId),
    index("played_songs_recording_idx").on(t.recordingKey),
    index("played_songs_song_track_idx").on(t.songTrack),
    index("played_songs_online_idx").on(t.online, t.state),
    index("played_songs_album_hint_idx").on(t.albumHint),
  ],
);

const keptSums = {
  span: integer("span").notNull(),
  bucket: integer("bucket").notNull(),
  countedPlays: integer("counted_plays").notNull(),
};

export const playBuckets = sqliteTable(
  "play_buckets",
  {
    song: text("song").notNull(),
    ...keptSums,
    listenedMs: integer("listened_ms").notNull(),
    latestPlayAt: integer("latest_play_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.song, t.span, t.bucket] })],
);

/** Days of a song's `play_buckets` a write to the history changed, to count again. */
export const owedDays = sqliteTable(
  "owed_days",
  {
    song: text("song").notNull(),
    day: integer("day").notNull(),
  },
  (t) => [primaryKey({ columns: [t.song, t.day] })],
);

export const playCredits = sqliteTable(
  "play_credits",
  {
    song: text("song").notNull(),
    kind: text("kind", { enum: ["album", "artist", "credit", "song"] }).notNull(),
    entity: text("entity").notNull(),
    weight: integer("weight").notNull(),
    albumId: integer("album_id"),
    artistId: integer("artist_id"),
  },
  (t) => [
    primaryKey({ columns: [t.song, t.kind, t.entity] }),
    index("play_credits_entity_idx").on(t.kind, t.entity),
    index("play_credits_album_idx").on(t.albumId),
    index("play_credits_artist_idx").on(t.artistId),
  ],
);

export const creditedBuckets = sqliteTable(
  "credited_buckets",
  {
    kind: text("kind").notNull(),
    entity: text("entity").notNull(),
    ...keptSums,
    listenedMs: integer("listened_ms").notNull(),
    latestPlayAt: integer("latest_play_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.kind, t.span, t.bucket, t.entity] })],
);

export const playedEntities = sqliteTable(
  "played_entities",
  {
    kind: text("kind").notNull(),
    entity: text("entity").notNull(),
    sortKey: text("sort_key").notNull(),
    item: text("item").notNull(),
    playedAt: integer("played_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.kind, t.entity] })],
);

export const playedRecordings = sqliteTable("played_recordings", {
  recordingKey: text("recording_key").primaryKey(),
  countedPlays: integer("counted_plays").notNull(),
});

export const playlistPlayBuckets = sqliteTable(
  "playlist_play_buckets",
  {
    contextId: text("context_id").notNull(),
    ...keptSums,
    latestPlayAt: integer("latest_play_at"),
  },
  (t) => [
    primaryKey({ columns: [t.contextId, t.span, t.bucket] }),
    index("playlist_play_buckets_bucket_idx").on(t.span, t.bucket),
  ],
);

export const keptTotalsState = sqliteTable("kept_totals_state", {
  id: integer("id").primaryKey(),
  /** Bumped when what Core matches streamed songs against changes. */
  generation: integer("generation").notNull(),
  seededThrough: integer("seeded_through").notNull(),
  seedUntil: integer("seed_until").notNull(),
});

/**
 * Disliked songs (Core's `DislikedSong`, `dislikes.ts`): each by the identity
 * favorites use, as its queue track id (a Library song's Track id as text, a
 * YT Music song's `yt:` video), with the song as it was listed when disliked,
 * so the list of them needs no other read. A dislike outlives its song's
 * file. They sync with the Wave account (`db/syncRows.ts`), a removed one
 * staying as a tombstone (`deleted`).
 */
export const dislikes = sqliteTable(
  "dislikes",
  {
    songKey: text("song_key").primaryKey(),
    title: text("title").notNull(),
    /** The song's artists, a JSON array of names. */
    artists: text("artists").notNull(),
    durationMs: integer("duration_ms"),
    /** When the song was disliked (the Disliked songs list is newest first). */
    dislikedAt: integer("disliked_at").notNull(),
    ...changeStamp(),
  },
  (t) => [
    index("dislikes_disliked_at_idx").on(t.dislikedAt),
    index("dislikes_pushed_idx").on(t.pushed),
  ],
);

/**
 * Lyrics the Lyrics view found online for non-D songs (Core's `SavedLyrics`),
 * by YouTube video: the lyrics, or a miss ([lyrics] null) remembered for a
 * week (`LYRICS_MISS_RETRY_MS`). Reopening one shows them at once, offline
 * too. This phone only, never synced.
 */
export const savedLyrics = sqliteTable("saved_lyrics", {
  videoId: text("video_id").primaryKey(),
  /** LRC when [synced], plain text otherwise; null for a miss. */
  lyrics: text("lyrics"),
  synced: integer("synced", { mode: "boolean" }).notNull().default(false),
  /** When the search was made (ms since the epoch). */
  checkedAt: integer("checked_at").notNull(),
});

/** Word positions for saved streamed-song lyrics, searchable offline by video. */
export const savedLyricsSearchIndex = sqliteTable("saved_lyrics_search_index", {
  videoId: text("video_id")
    .primaryKey()
    .references(() => savedLyrics.videoId, { onDelete: "cascade" }),
  lyrics: text("lyrics").notNull(),
  /** `LYRICS_INDEX_VERSION` when written; older rows are read again in the background. */
  version: integer("version").notNull().default(0),
});

export const savedLyricsSearchWords = sqliteTable(
  "saved_lyrics_search_words",
  {
    videoId: text("video_id")
      .notNull()
      .references(() => savedLyricsSearchIndex.videoId, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    word: text("word").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.videoId, t.position] }),
    index("saved_lyrics_search_word_idx").on(t.word, t.videoId, t.position),
  ],
);

/**
 * The songs a quality replacement found no better copy of (Core's
 * `noBetterCopies`): no equivalent file for a past upgrade, no YouTube Music match
 * for a downgrade, or a failure after retries. Each keeps its file and isn't
 * offered in that direction again. Goes with its Track; this phone only.
 */
export const noBetterCopies = sqliteTable(
  "no_better_copies",
  {
    trackId: integer("track_id")
      .notNull()
      .references(() => tracks.id, { onDelete: "cascade" }),
    /** Core's `QualityDirection`: "upgrade" or "downgrade". */
    direction: text("direction").notNull(),
  },
  (t) => [primaryKey({ columns: [t.trackId, t.direction] })],
);

/**
 * Library songs whose file has no lyrics and for which the Lyrics view's
 * online search found none (Core's `libraryLyrics`): not searched again for
 * a week (`LYRICS_MISS_RETRY_MS`). Lyrics it finds go into the file, so only
 * misses are kept. This phone only, never synced.
 */
export const lyricsMisses = sqliteTable("lyrics_misses", {
  trackId: integer("track_id")
    .primaryKey()
    .references(() => tracks.id, { onDelete: "cascade" }),
  /** When the search found nothing (ms since the epoch). */
  checkedAt: integer("checked_at").notNull(),
});

/**
 * The last search for a music video's original (Core's `OriginalSearch`), by the video's id: a
 * playlist entry's or a Library file's (`tracks.video_id`). [original] is the original found,
 * stored as a playlist entry stores a song (Core's `writePlaylistYtSong`), and null for a miss,
 * searched again 30 days after [searchedAt] (Core's `originalSearchDue`). Stays on this phone:
 * an entry swapped for its original syncs, and each phone searches its own Library files.
 */
export const videoOriginals = sqliteTable("video_originals", {
  videoId: text("video_id").primaryKey(),
  /** When the search answered (ms since the epoch). */
  searchedAt: integer("searched_at").notNull(),
  original: text("original"),
});

/** Timestamp-free local lyrics text used to narrow Search candidates. Never synced. */
export const lyricsSearchIndex = sqliteTable("lyrics_search_index", {
  trackId: integer("track_id")
    .primaryKey()
    .references(() => tracks.id, { onDelete: "cascade" }),
  lyrics: text("lyrics").notNull(),
  /** `LYRICS_INDEX_VERSION` when written; older rows are read again in the background. */
  version: integer("version").notNull().default(0),
});

/** Word positions are indexed for contiguous lyric phrase candidate lookup. */
export const lyricsSearchWords = sqliteTable(
  "lyrics_search_words",
  {
    trackId: integer("track_id")
      .notNull()
      .references(() => lyricsSearchIndex.trackId, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    word: text("word").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.trackId, t.position] }),
    index("lyrics_search_word_idx").on(t.word, t.trackId, t.position),
  ],
);

/**
 * The candidate catalog (docs/spec.md, "Candidate catalog"): the YT Music
 * songs radios and artist pages brought (`writePlaylistYtSong`'s JSON, by
 * video), with when first and last seen. Core decides what comes in and
 * what leaves (`catalogSeen`, `catalogLeaving`). A rebuildable cache, like
 * the saved mixes: this phone only, never synced.
 */
export const candidateSongs = sqliteTable(
  "candidate_songs",
  {
    videoId: text("video_id").primaryKey(),
    song: text("song").notNull(),
    firstSeenAt: integer("first_seen_at").notNull(),
    lastSeenAt: integer("last_seen_at").notNull(),
  },
  (t) => [index("candidate_songs_last_seen_idx").on(t.lastSeenAt)],
);

/**
 * The candidate catalog's radio evidence: each radio that brought a song,
 * by its seed artist (Core's `catalogSeedKey`), and when it last did. A
 * song's radio count is its rows; an artist's radio is the songs of its
 * seed key. This phone only, never synced.
 */
export const candidateRadios = sqliteTable(
  "candidate_radios",
  {
    videoId: text("video_id")
      .notNull()
      .references(() => candidateSongs.videoId, { onDelete: "cascade" }),
    seedKey: text("seed_key").notNull(),
    seedName: text("seed_name").notNull(),
    lastSeenAt: integer("last_seen_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.videoId, t.seedKey] }),
    index("candidate_radios_seed_idx").on(t.seedKey),
    index("candidate_radios_last_seen_idx").on(t.lastSeenAt),
  ],
);

/**
 * Files Wave must delete, recorded in the transaction that made them
 * leftovers: a quality replacement's old file once its Track took the new
 * one (`replaceTrackFile`), or a failed replacement's new file. Cleared once
 * the file is gone or missing; each launch and each replacement run finishes
 * what's still here (the app's `finishFileDeletions`), and scans leave these
 * files out. This phone only, never synced.
 */
export const fileDeletions = sqliteTable("file_deletions", {
  path: text("path").primaryKey(),
  /** When the deletion was recorded (ms since the epoch). */
  recordedAt: integer("recorded_at").notNull(),
});

/**
 * Each genre song's sort keys (#601), so a genre's pages are index seeks in
 * every sort: one row per Track and genre it is listed under, its own and the one it has beside it
 * (`trackGenreDecisions`, #2813), its nulls as Core's
 * `songOrderTerms` read them (no disc is disc 1, no track number sorts last).
 * Path (null as empty text) and id finish every index, including large runs
 * of identical names. Brazilian funk under a name stores also give other music is listed as
 * Brazilian funk alone (#2855). Triggers in migrations 0109 and 0110 keep it, whoever writes the
 * tracks, their credits, artists, albums, genres or decisions.
 */
export const genreOrder = sqliteTable(
  "genre_order",
  {
    /** The Track's id. */
    id: integer("id").notNull(),
    genreId: integer("genre_id").notNull(),
    titleSort: text("title_sort").notNull(),
    artistSort: text("artist_sort").notNull(),
    albumSort: text("album_sort").notNull(),
    albumId: integer("album_id").notNull(),
    discNumber: integer("disc_number").notNull(),
    trackNumber: integer("track_number").notNull(),
    addedAt: integer("added_at").notNull(),
    path: text("path").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.id, t.genreId] }),
    index("genre_order_song").on(t.genreId, t.id),
    index("genre_order_title_asc").on(t.genreId, t.titleSort, t.artistSort, t.path, t.id),
    index("genre_order_title_desc").on(
      t.genreId,
      sql`${t.titleSort} desc`,
      t.artistSort,
      t.path,
      t.id,
    ),
    index("genre_order_artist_asc").on(
      t.genreId,
      t.artistSort,
      t.albumSort,
      t.albumId,
      t.discNumber,
      t.trackNumber,
      t.titleSort,
      t.path,
      t.id,
    ),
    index("genre_order_artist_desc").on(
      t.genreId,
      sql`${t.artistSort} desc`,
      t.albumSort,
      t.albumId,
      t.discNumber,
      t.trackNumber,
      t.titleSort,
      t.path,
      t.id,
    ),
    index("genre_order_album_asc").on(
      t.genreId,
      t.albumSort,
      t.albumId,
      t.discNumber,
      t.trackNumber,
      t.titleSort,
      t.path,
      t.id,
    ),
    index("genre_order_album_desc").on(
      t.genreId,
      sql`${t.albumSort} desc`,
      t.albumId,
      t.discNumber,
      t.trackNumber,
      t.titleSort,
      t.path,
      t.id,
    ),
    index("genre_order_added_asc").on(
      t.genreId,
      t.addedAt,
      t.titleSort,
      t.artistSort,
      t.path,
      t.id,
    ),
    index("genre_order_added_desc").on(
      t.genreId,
      sql`${t.addedAt} desc`,
      t.titleSort,
      t.artistSort,
      t.path,
      t.id,
    ),
  ],
);

/**
 * How many songs two genres have in common (#2854), so a genre family counts each of its songs once
 * without reading them. Each pair is one row, its lower genre id first; one that no longer shares a
 * song stays at 0. Triggers on `genre_order` in migration 0111 keep it.
 */
export const genrePairs = sqliteTable(
  "genre_pairs",
  {
    genreId: integer("genre_id").notNull(),
    otherId: integer("other_id").notNull(),
    trackCount: integer("track_count").notNull(),
  },
  (t) => [primaryKey({ columns: [t.genreId, t.otherId] })],
);

/**
 * How many times each genre's order has changed (#601): a paged read of it
 * started at one revision stops once another is written. Never reset, so a
 * page of a removed genre can't match a later one with its id.
 */
export const genreOrderRevisions = sqliteTable("genre_order_revisions", {
  genreId: integer("genre_id").primaryKey(),
  revision: integer("revision").notNull(),
});

/**
 * What a genre's name says of Brazilian funk (Core's `funkGenre`, #2855), only for names that say
 * something: the triggers that file songs read it (`brazilianFunkMigration.ts`).
 */
export const funkGenreNames = sqliteTable("funk_genre_names", {
  name: text("name").primaryKey(),
  brazilian: integer("brazilian", { mode: "boolean" }).notNull(),
  ambiguous: integer("ambiguous", { mode: "boolean" }).notNull(),
});

/** The songs whose own genres, tagged or beside the tag, say Brazilian funk. Triggers keep it. */
export const brazilianFunkSongs = sqliteTable("brazilian_funk_songs", {
  trackId: integer("track_id").primaryKey(),
});

/** How many of those songs credit each artist; no row for none. Triggers keep it. */
export const brazilianFunkArtists = sqliteTable("brazilian_funk_artists", {
  artistId: integer("artist_id").primaryKey(),
  songs: integer("songs").notNull(),
});

/**
 * Follows are independent of the scanned library, so deleting files keeps them.
 * They sync with the Wave account; an unfollow is a tombstone (`deleted`).
 */
export const follows = sqliteTable("follows", {
  key: text("key").primaryKey(),
  name: text("name").notNull(),
  level: text("level").$type<import("@wave/core").FollowLevel>().notNull(),
  followedAt: integer("followed_at").notNull(),
  deezerId: integer("deezer_id"),
  ytBrowseId: text("yt_browse_id"),
  ...changeStamp(),
});

export const followReleaseCache = sqliteTable("follow_release_cache", {
  key: text("key").primaryKey(),
  releases: text("releases", { mode: "json" })
    .$type<import("@wave/core").FollowRelease[]>()
    .notNull(),
  checkedAt: integer("checked_at").notNull(),
  /** The artist's Deezer id as a release lookup found it, so it isn't searched for again. */
  deezerId: integer("deezer_id"),
});
/** Releases hidden from New from Artists You Follow, synced with the Wave account. */
export const hiddenFollowReleases = sqliteTable("hidden_follow_releases", {
  key: text("key").primaryKey(),
  ...changeStamp(),
});
/**
 * Follow suggestions the owner dismissed, by follow key (`followArtistKey`):
 * never suggested again. Undo leaves a tombstone (`deleted`), so the row has
 * the shape synced rows have.
 */
export const dismissedFollowSuggestions = sqliteTable("dismissed_follow_suggestions", {
  key: text("key").primaryKey(),
  dismissedAt: integer("dismissed_at").notNull(),
  ...changeStamp(),
});

export const followShowCache = sqliteTable("follow_show_cache", {
  key: text("key").primaryKey(),
  attractionId: text("attraction_id").notNull(),
  country: text("country").notNull(),
  shows: text("shows", { mode: "json" }).$type<import("@wave/core").FollowShow[]>().notNull(),
  checkedAt: integer("checked_at").notNull(),
});
/** Shows that notified here or on another phone of the Wave account, by Ticketmaster event id. */
export const notifiedFollowShows = sqliteTable("notified_follow_shows", {
  id: text("id").primaryKey(),
  ...changeStamp(),
});

/** Deezer genre answers for streamed songs; null records a completed lookup with no genre. */
export const streamedGenres = sqliteTable("streamed_genres", {
  videoId: text("video_id").primaryKey(),
  genre: text("genre"),
});

/** Deezer and MusicBrainz lookup answers for release dates, keyed by Core's releaseAnswerKey. */
export const releaseAnswers = sqliteTable("release_answers", {
  key: text("key").primaryKey(),
  date: text("date"),
  source: text("source", {
    enum: ["first-release", "year", "album", "unknown", "failed"],
  }).notNull(),
  retryAt: integer("retry_at"),
  version: integer("version"),
  /** Its failed requests in a row (#2712); null for none. */
  failures: integer("failures"),
});

/**
 * The key a playlist's streamed video has in `release_answers` (Core's `releaseAnswerKey`, which
 * SQL can't make), so SQLite finds the videos due for a release date by itself (#2735). It holds
 * for one entry: a newer entry of the video, or another once that one goes, is keyed again. Null
 * for an entry no lookup can ask about. Phone-local, never synced.
 */
export const releaseVideos = sqliteTable("release_videos", {
  videoId: text("video_id").primaryKey(),
  /** The playlist entry keyed. No foreign key: a stale one is keyed again. */
  entryId: integer("entry_id").notNull(),
  key: text("key"),
  /** The key a date the owner typed for it has (Core's `typedReleaseKey`): such a song is never due. */
  typedKey: text("typed_key"),
});

/**
 * ReccoBeats features for Library songs, found by the ISRC their file has (`tracks.isrc`), which
 * the row keeps: features of another ISRC stop counting. Phone-local, never synced.
 */
export const djLibraryMoodFeatures = sqliteTable("dj_library_mood_features", {
  trackId: integer("track_id")
    .primaryKey()
    .references(() => tracks.id, { onDelete: "cascade" }),
  isrc: text("isrc").notNull(),
  energy: real("energy"),
  valence: real("valence"),
  acousticness: real("acousticness"),
  mode: integer("mode"),
  checkedAt: integer("checked_at").notNull(),
});

/** ReccoBeats features for candidate catalog songs. Phone-local, keyed by YT Music video id. */
export const djMoodFeatures = sqliteTable("dj_mood_features", {
  videoId: text("video_id")
    .primaryKey()
    .references(() => candidateSongs.videoId, { onDelete: "cascade" }),
  isrc: text("isrc"),
  energy: real("energy"),
  valence: real("valence"),
  acousticness: real("acousticness"),
  mode: integer("mode"),
  checkedAt: integer("checked_at").notNull(),
  /** Lookups that failed in a row since the last answer (#1449): `DJ_MOOD_MAX_FAILURES` leaves it. */
  evidence: text("evidence"),
  failures: integer("failures").notNull().default(0),
});

/**
 * Each recording's genre classification on this device (spec #2100): decided by Core
 * (`classifyGenre`) from the listener's choice, the file tag and each source's cached answer,
 * under the rules of `rules` (`GENRE_CLASSIFICATION_RULES`). Keyed by the key a recording's
 * copies share (`genreRecordingKey`), so a Library copy and a stream share it. `shown` holds the
 * confirmed genres written to its Library copies that had none, so a later decision can tell
 * them from a file tag. This device only, never synced.
 */
export const genreClassifications = sqliteTable(
  "genre_classifications",
  {
    recording: text("recording").primaryKey(),
    rules: text("rules").notNull(),
    outcome: text("outcome", {
      enum: ["confirmed", "provisional", "conflicting", "unknown"],
    }).notNull(),
    reason: text("reason").notNull(),
    /** The decided genres, best supported first (JSON array). */
    genres: text("genres", { mode: "json" }).$type<string[]>().notNull(),
    /** The style of the first decided genre that has one (Core's `genreStyle`); null without. */
    style: text("style"),
    /** The evidence the decision used (JSON, Core's `GenreEvidenceUsed[]`). */
    evidence: text("evidence", { mode: "json" })
      .$type<import("@wave/core").GenreEvidenceUsed[]>()
      .notNull(),
    shown: text("shown", { mode: "json" }).$type<string[]>(),
    decidedAt: integer("decided_at").notNull(),
    /** The recording's lead artist (Core's `genreArtistKey`): their genres reopen the decision. */
    artist: text("artist"),
  },
  (t) => [index("genre_classifications_artist_idx").on(t.artist)],
);

/** Each source's answer for a recording, with the source version it came from. This device only. */
export const genreSourceAnswers = sqliteTable(
  "genre_source_answers",
  {
    recording: text("recording").notNull(),
    source: text("source").notNull(),
    version: text("version").notNull(),
    answer: text("answer", { mode: "json" })
      .$type<import("@wave/core").GenreSourceAnswer>()
      .notNull(),
    checkedAt: integer("checked_at").notNull(),
    /** The recording's lead artist (Core's `genreArtistKey`), to find their other songs' answers. */
    artist: text("artist"),
  },
  (t) => [
    primaryKey({ columns: [t.recording, t.source] }),
    index("genre_source_answers_artist_idx").on(t.artist),
  ],
);

/**
 * Each answer about an artist, by their id in a catalogue: one serves all their songs (#2809).
 * This device only.
 */
export const genreArtistAnswers = sqliteTable(
  "genre_artist_answers",
  {
    catalogue: text("catalogue", { enum: ["deezer", "apple"] }).notNull(),
    artistId: integer("artist_id").notNull(),
    source: text("source").notNull(),
    answer: text("answer", { mode: "json" })
      .$type<import("@wave/core").GenreSourceAnswer>()
      .notNull(),
  },
  (t) => [primaryKey({ columns: [t.catalogue, t.artistId, t.source] })],
);

/**
 * The copies of each classified recording: `track:<id>` for a Library song, `video:<id>` for a
 * stream. This device only.
 */
export const genreCopies = sqliteTable(
  "genre_copies",
  {
    copy: text("copy").primaryKey(),
    recording: text("recording").notNull(),
  },
  (t) => [index("genre_copies_recording_idx").on(t.recording)],
);

/**
 * What the genre pass decided for each Library song (#2812): the one genre it has beside its own
 * (a broad tag or a broad confirmed genre), or its probable one without any. It is never the song's
 * genre (`tracks.genre_id`), never synced and never written to a file. This device only.
 */
export const trackGenreDecisions = sqliteTable(
  "track_genre_decisions",
  {
    trackId: integer("track_id")
      .primaryKey()
      .references(() => tracks.id, { onDelete: "cascade" }),
    /** Its recording (`genreRecordingKey`), whose cached answers decided it. */
    recording: text("recording").notNull(),
    /** The rules it was decided under (`genreClassificationVersion`). */
    rules: text("rules").notNull(),
    /** The song's own genres when it was decided (`ownGenresSql`); other ones make it stale. */
    own: text("own"),
    /** The genre and its key (`identityKey`), as `genres` keys one; null without one. */
    genreKey: text("genre_key"),
    genre: text("genre"),
    /** False when the genre is only probable. */
    confirmed: integer("confirmed", { mode: "boolean" }).notNull(),
    /** Where the genre was first claimed (Core's `GenreClaim.origin`). */
    origin: text("origin"),
    /** The song's tag is a wrong one Wave wrote, and [genre] the right one. */
    replacesTag: integer("replaces_tag", { mode: "boolean" }).notNull(),
    /** What Library Health offers in the tag's place (Core's `GenreClassificationStep.offer`). */
    offer: text("offer"),
    /** The song's lead artist (Core's `genreArtistKey`): their genres reopen the decision. */
    artist: text("artist"),
  },
  (t) => [
    index("track_genre_decisions_genre_idx").on(t.genreKey, t.trackId),
    index("track_genre_decisions_recording_idx").on(t.recording),
    index("track_genre_decisions_artist_idx").on(t.artist),
  ],
);

/**
 * The last time Fix Songs looked up each problem of a file (Core's `FixAttempt`), found or not, by
 * a run started by hand or a batch of its own: a song not found rests before the same search is
 * made again (Core's `autoFixesDue`). A failure is kept beside it (`failedAt`), as it isn't a song
 * not found. This phone only, never synced.
 */
export const fixAttempts = sqliteTable(
  "fix_attempts",
  {
    trackId: integer("track_id")
      .notNull()
      .references(() => tracks.id, { onDelete: "cascade" }),
    problem: text("problem", { enum: ["cover", "genre", "lyrics", "place"] }).notNull(),
    /** When it was looked up (ms since the epoch). */
    lookedUpAt: integer("looked_up_at").notNull(),
    /** The search rules it was looked up by (Core's `FIX_SEARCH_RULES`). */
    rules: integer("rules").notNull(),
    /** When Wave last filled it on its own; null when it never did. */
    autoFilledAt: integer("auto_filled_at"),
    /** When a fix last failed at it; null once it is looked up to the end. */
    failedAt: integer("failed_at"),
  },
  (t) => [primaryKey({ columns: [t.trackId, t.problem] })],
);

/**
 * What Wave did on its own to the genre of a file that had another (#2929): the genres it had,
 * exactly as its tags named them, and the one written over them, for Updated Genres and its Undo.
 * One row per file: Wave replaces a file's genre on its own once. This phone only, never synced.
 */
export const genreChanges = sqliteTable("genre_changes", {
  trackId: integer("track_id")
    .primaryKey()
    .references(() => tracks.id, { onDelete: "cascade" }),
  /**
   * `replacing` and `undoing` are kept before the file is written, and settled on the next start
   * when a kill leaves one. An `undone` song's genre is never offered for replacement again. A
   * `failed` one (it couldn't be read or written) rests a day, a `kept` one (its file has another
   * genre than the offer was made against, or a kill came before the write) much longer.
   */
  state: text("state", {
    enum: ["replacing", "replaced", "undoing", "undone", "failed", "kept"],
  }).notNull(),
  /** The genres the file had, in its order; null when nothing was written. */
  before: text("before", { mode: "json" }).$type<readonly string[]>(),
  /** The genre written; null when nothing was written. */
  after: text("after"),
  /** When it was replaced, kept or failed (ms since the epoch). */
  changedAt: integer("changed_at").notNull(),
});

/** One head and one tail per Library file. Smart Crossfade never syncs these. */
export const beatEdges = sqliteTable(
  "beat_edges",
  {
    trackId: integer("track_id")
      .notNull()
      .references(() => tracks.id, { onDelete: "cascade" }),
    tail: integer("tail", { mode: "boolean" }).notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    modifiedAt: integer("modified_at").notNull(),
    method: integer("method").notNull(),
    result: text("result").notNull(),
  },
  (t) => [primaryKey({ columns: [t.trackId, t.tail] })],
);
