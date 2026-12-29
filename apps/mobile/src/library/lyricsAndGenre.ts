/**
 * Fix Song (docs/spec.md, "Lyrics and genre"): looks up online what a song
 * lacks (lyrics on LRCLIB; track number, year and explicit flag on
 * Deezer; a genre several sources decide), writes
 * what it finds into the file (the native `writeLyricsAndGenre`) and updates
 * its index entry. Which songs it's for, which requests are made, which
 * result is the song, what gets written and how a run went are Core's
 * (`lyricsAndGenre.ts`); this file fetches, writes and re-indexes.
 *
 * The pieces are separate so other features can reuse them: tagging a
 * downloaded file is `lookUpLyricsAndGenre` then `writeLyricsAndGenre`.
 */
import {
  advisoryTag,
  agreedAlbumYear,
  carryHealthMarks,
  albumListing,
  type AlbumListing,
  uncontestedAlbumYear,
  healthAlbumRetry,
  lacksAlbumPlace,
  type DeezerTags,
  ytMusicFoundLyrics,
  canFixSong,
  fixLookups,
  fixServices,
  lookupsUnreachable,
  lookupFailureLine,
  missingProblems,
  missingTags,
  settledTags,
  foundRelease,
  healthSearch,
  songLacks,
  songLookup,
  songReleasePlace,
  songReleasesToRead,
  type SongRelease,
  type SongReleasePlace,
  songTagOutcome,
  tagWriteFailureLine,
  videoAlbumNotFound,
  ytAlbumPlace,
  ytAlbumQuery,
  ytReleasePlace,
  songsYtAlbums,
  type YtAlbum,
  type YtArtistAlbum,
  type YtAlbumPlace,
  type YtReleasePlace,
  knownPages,
  type FixProblem,
  type FoundLyrics,
  type FixSongsService,
  type FoundTags,
  type HealthSong,
  type IndexedTags,
  type LookupService,
  type SongLookup,
  type SongTagOutcome,
  type TagLookup,
  type TagWriteFile,
  type TagWriteOrigin,
  type TagWriteReport,
  type TagWriteStep,
} from "@wave/core";
import { createLookups, INSTRUMENTAL, type LyricsLookup } from "@wave/client/downloads/lookups";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";

import { WaveYtDownloads } from "@/native/waveYtDownloads";
import { readYtAlbum } from "@/ytmusic/albumPages";
import { askYtMusic } from "@/ytmusic/askYtMusic";
import { withSearchTurn } from "@/ytmusic/searchAllowance";
import type { YtMusic, YtMusicError } from "@/ytmusic/YtMusic";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { WaveNative, type NativeTagWrite, type NativeTagWriteFailed } from "@/native/waveNative";
import { lyricsAndGenreLookupsEnabled } from "@/settings/lyricsAndGenre";

import {
  libraryEdited,
  songsFilledIn,
  streamedGenresEdited,
  toIndexedArtwork,
  toIndexedTrack,
} from "./LibraryScan";
import { publishSavedStars } from "./libraryChanges";
import { LibraryStore } from "./LibraryStore";

import type { SongFix } from "./autoFixRun";
import type { GenreWrite } from "./genreUpdatesRun";
import { healthMarks } from "./healthMarks";
import { lyricsWritten } from "./lyricsEdits";

/** LRCLIB or Deezer couldn't be reached, or answered with something that isn't a result. */
export class LookupFailed extends Data.TaggedError("LookupFailed")<{
  readonly cause: unknown;
  /** The services asked, none of which answered, when known. */
  readonly services?: readonly FixSongsService[];
}> {}

/** Settings turned lookups off: no request was made. */
// oxlint-disable-next-line typescript/no-empty-object-type -- Effect TaggedError uses {} for a tag-only error with no fields.
export class LookupsOff extends Data.TaggedError("LookupsOff")<{}> {}

/**
 * The file couldn't be written; it is left as it was. [step] and [file] are
 * what the native writer said (Core's `TagWriteFailure`), null when it didn't.
 */
export class TagWriteFailed extends Data.TaggedError("TagWriteFailed")<{
  readonly cause: unknown;
  readonly step: TagWriteStep | null;
  readonly file: TagWriteFile | null;
}> {}

/** The native exception a tag write failed with: its Java class is its name. */
class NativeTagWriteError extends Error {
  constructor(exception: string, message: string) {
    super(message);
    this.name = exception;
  }
}

/** Whether the phone had no room to write a song safely (the native `NoRoomToTagException`). */
const noRoom = ({ cause }: TagWriteFailed): boolean =>
  cause instanceof NativeTagWriteError && cause.name.endsWith("NoRoomToTagException");

/** A song to fix: its file, what is sent about it, and what it already has. */
export interface TaggableSong extends IndexedTags {
  /** The Library index id, when the song comes from it. */
  readonly id?: number;
  readonly videoId?: string | null;
  readonly path: string;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly durationMs: number;
}

/** A lookup (every request it makes) that takes longer than this has failed. */
const LOOKUP_TIMEOUT = "30 seconds";

/**
 * How many requests each problem's lookups have lost so far: a song whose own lost one wasn't
 * looked up to the end for it (`SongFix.answered`). Another song's loss at the same moment only
 * means one more try.
 */
const lost: Record<FixProblem, number> = { cover: 0, genre: 0, lyrics: 0, place: 0 };
const lose = (...problems: readonly FixProblem[]): void => {
  for (const problem of problems) lost[problem] += 1;
};

const { findLyrics, findHealthLyrics, findDeezerTags } = createLookups(
  (...args) => fetch(...args),
  (cause) => {
    lose("place");
    logLookupFailure("Deezer album tracklist lookup", "Deezer", cause);
  },
);

/**
 * One service's lookup, settled: what it answered, or that it failed (or took
 * too long), logged with the service and the original error.
 */
const settle = <A>(
  service: FixSongsService,
  find: (signal: AbortSignal) => Promise<A>,
): Effect.Effect<TagLookup<A>> =>
  Effect.tryPromise(find).pipe(
    Effect.timeout(LOOKUP_TIMEOUT),
    Effect.match({
      onSuccess: (value): TagLookup<A> => ({ ok: true, value }),
      onFailure: (cause): TagLookup<A> => {
        if (service === "LRCLIB") lose("lyrics");
        else lose("cover", "place");
        logLookupFailure("Fix Song lookup", service, cause);
        return { ok: false };
      },
    }),
  );

/**
 * [song]'s lyrics on LRCLIB alone, matched as Fix Song matches them (Core's
 * `pickFoundLyrics`: synced preferred, within 2 s of its length); null when
 * LRCLIB has none. Fails with `LookupFailed` when LRCLIB can't be reached in
 * time, and with `LookupsOff` (sending nothing) when Settings turned lookups
 * off. The Lyrics view's search for a non-D song.
 */
export const searchLrclibLyrics = (
  song: SongLookup,
): Effect.Effect<FoundLyrics | null, LookupFailed | LookupsOff> => {
  if (!lyricsAndGenreLookupsEnabled()) return Effect.fail(new LookupsOff());
  return Effect.tryPromise({
    try: (signal) => findLyrics(song, signal),
    catch: (cause) => new LookupFailed({ cause }),
  }).pipe(
    Effect.timeout(LOOKUP_TIMEOUT),
    // Taking too long is failing.
    Effect.mapError((error) =>
      error instanceof LookupFailed ? error : new LookupFailed({ cause: error }),
    ),
  );
};

/** YT Music's lyrics for [videoId]: its watch page says where they are, if anywhere. */
export const ytMusicLyrics = (videoId: string) =>
  Effect.gen(function* () {
    const watch = yield* Effect.tryPromise(() => WaveYtDownloads.watchSong(videoId));
    if (watch.lyricsBrowseId === null) return null;
    const browseId = watch.lyricsBrowseId;
    return ytMusicFoundLyrics(yield* Effect.tryPromise(() => WaveYtDownloads.lyrics(browseId)));
  }).pipe(Effect.timeout(LOOKUP_TIMEOUT));

/** Asks again after [first], spaced like songs are; what [first] found survives a miss or a failure. */
const askAgain = <A>(
  service: FixSongsService,
  first: TagLookup<A | null>,
  find: (signal: AbortSignal) => Promise<A | null>,
) =>
  Effect.gen(function* () {
    yield* Effect.sleep(SONG_MIN_MS);
    if (!lyricsAndGenreLookupsEnabled()) return yield* new LookupsOff();
    const second = yield* settle(service, find);
    return first.ok && first.value !== null && (!second.ok || second.value === null)
      ? first
      : second;
  });

/** [song]'s lyrics on LRCLIB; Library Health searches twice, and learns of an instrumental. */
const searchLyrics = (song: SongLookup, health: boolean) =>
  Effect.gen(function* () {
    if (!health) return yield* settle<LyricsLookup>("LRCLIB", (signal) => findLyrics(song, signal));
    const first = yield* settle("LRCLIB", (signal) => findHealthLyrics(song, signal, "health"));
    if (!first.ok || first.value !== null) return first;
    return yield* askAgain("LRCLIB", first, (signal) => findHealthLyrics(song, signal, "fallback"));
  });

/** What Deezer says of [song]; Library Health searches more broadly, then on the song's own album. */
const searchDeezer = (song: SongLookup, has: IndexedTags, health: boolean) =>
  Effect.gen(function* () {
    const first = yield* settle("Deezer", (signal) =>
      findDeezerTags(song, has, signal, health ? "health" : undefined),
    );
    if (!health || !first.ok) return first;
    const found =
      first.value === null
        ? yield* askAgain("Deezer", first, (signal) =>
            findDeezerTags(song, has, signal, "fallback"),
          )
        : first;
    if (!found.ok || !healthAlbumRetry(song, has, found.value)) return found;
    return yield* askAgain<DeezerTags>("Deezer", found, async (signal) => {
      const next = await findDeezerTags(song, has, signal, "album");
      return next === null || found.value === null
        ? next
        : { ...next, explicit: found.value.explicit };
    });
  });

/** What is known of where a song sits on its album before LRCLIB and Deezer are asked. */
interface KnownPlace extends YtReleasePlace {
  /** The album's releases on YouTube Music; null when it wasn't asked or didn't answer. */
  readonly releases: readonly YtAlbum[] | null;
  /** The file's own video on its album, whatever its name; null when unknown. */
  readonly own: SongRelease | null;
  /** What the search for the song's album said of it (Core's `AlbumListing`). */
  readonly listing: AlbumListing;
  /** Whether no other Library song is on an album of that name. */
  readonly alone: boolean;
}

const NO_PLACE: KnownPlace = {
  trackNumber: null,
  discNumber: null,
  year: null,
  disputed: { trackNumber: false, year: false },
  releases: null,
  own: null,
  listing: null,
  alone: false,
};

/** Album searches kept: an album's songs mostly come one after another, and share one. */
const ALBUM_SEARCHES_KEPT = 24;
const albumSearches = knownPages<readonly YtArtistAlbum[]>(ALBUM_SEARCHES_KEPT);

/** After an album search fails or gets no turn in time, songs go without one for this long. */
const ALBUM_SEARCH_REST_MS = 5 * 60_000;
let albumSearchRestUntil = 0;
/** Whether album searches may be made now; a song that goes without one isn't looked up to the end. */
const albumSearchesOpen = (): boolean => {
  if (Date.now() >= albumSearchRestUntil) return true;
  lose("place");
  return false;
};

/** What YouTube Music answers a [search] for [query] that takes its turn; a failure starts the rest. */
const searched = <A, E extends { readonly reason: YtMusicError["reason"] }>(
  query: string,
  search: (yt: YtMusic["Service"]) => Effect.Effect<A, E>,
) =>
  Effect.gen(function* () {
    const rest = Effect.sync(() => {
      albumSearchRestUntil = Date.now() + ALBUM_SEARCH_REST_MS;
    });
    const answer = yield* Effect.tryPromise((signal) =>
      askYtMusic((yt) => withSearchTurn("fixSongs", query, search(yt)), signal),
    ).pipe(
      Effect.timeout(LOOKUP_TIMEOUT),
      Effect.tapError(() => rest),
    );
    if (Result.isFailure(answer)) {
      yield* rest;
      return yield* Effect.fail(answer.failure);
    }
    return answer.success;
  });

/** YouTube Music's albums for [query]. */
const searchedAlbums = (query: string) =>
  Effect.gen(function* () {
    const known = albumSearches.get(query);
    if (known !== undefined) return known;
    const albums = yield* searched(query, (yt) => yt.searchAlbums(query));
    albumSearches.set(query, albums);
    return albums;
  });

/** [read] from YouTube Music, or [none] when it failed or took too long, logged as [what]. */
const orNone = <A, B>(what: string, none: B, read: Effect.Effect<A, unknown>) =>
  read.pipe(
    Effect.timeout(LOOKUP_TIMEOUT),
    Effect.catch((cause) =>
      Effect.sync(() => {
        lose("place");
        logLookupFailure(what, "YT Music", cause);
        return none;
      }),
    ),
  );

/** From the YouTube Music page of the file's own video: no search can take another song for it. */
const ownVideoPlace = (videoId: string, song: TaggableSong) =>
  orNone(
    "Album lookup by a file's own video",
    null,
    Effect.gen(function* () {
      const { albumId } = yield* Effect.tryPromise(() => WaveYtDownloads.watchSong(videoId));
      if (albumId === null) return null;
      const album = yield* Effect.tryPromise(() => readYtAlbum(albumId));
      const { title, artist, durationMs } = song;
      return {
        place: ytAlbumPlace({ videoId, title, album: song.album }, album),
        release: foundRelease(
          {
            videoId,
            title,
            artists: [artist],
            album: album.title,
            durationMs,
            artworkUrl: null,
            explicit: false,
          },
          album,
        ),
      };
    }),
  );

/** From YouTube Music's releases of the song's album that have the song on them. */
const albumSearchPlace = (lookup: SongLookup) =>
  orNone(
    "Album search",
    NO_PLACE,
    Effect.gen(function* () {
      const albums = songsYtAlbums(lookup, yield* searchedAlbums(ytAlbumQuery(lookup)));
      const pages = yield* Effect.forEach(albums, ({ browseId }) =>
        Effect.tryPromise(() => readYtAlbum(browseId)),
      );
      const place = ytReleasePlace(lookup, pages);
      return {
        ...(place ?? NO_PLACE),
        releases: pages,
        listing: place === null ? albumListing(lookup, pages) : "with",
      };
    }),
  );

/** From the song's own releases on YouTube Music (Core's `songReleasePlace`), when its album didn't say. */
const songSearchPlace = (
  lookup: SongLookup,
  { own, listing, alone }: KnownPlace,
  known: number | null,
) =>
  orNone(
    "Song search",
    null,
    Effect.gen(function* () {
      const { title, artist } = healthSearch(lookup);
      const query = `${title} ${artist}`;
      const { songs } = yield* searched(query, (yt) => yt.searchSongs(query));
      const releases = yield* Effect.forEach(songReleasesToRead(lookup, songs), (song) =>
        Effect.tryPromise(async () => foundRelease(song, await readYtAlbum(song.albumId!))),
      );
      return songReleasePlace(lookup, { own, releases, listing, alone, known });
    }),
  );

/**
 * Where [song] sits on its album, and the album's year, the surest source first: the album's other
 * songs in the Library, then the file's own video, then, for Library Health, a search for the album.
 */
const knownPlace = (song: TaggableSong, lookup: SongLookup, health: boolean) =>
  Effect.gen(function* () {
    if (!lacksAlbumPlace(song)) return NO_PLACE;
    const { years, alone } = yield* (yield* LibraryStore).albumMates(song.path).pipe(
      Effect.catch((cause) =>
        Effect.sync(() => {
          console.warn(`[wave] couldn't read the songs of ${song.path}'s album`, cause);
          return { years: [], alone: false };
        }),
      ),
    );
    let known: KnownPlace = { ...NO_PLACE, alone, year: song.year ? null : agreedAlbumYear(years) };
    const lacking = () => lacksAlbumPlace(withPlace(song, known)) && ytMusicEnabled();
    const add = (more: YtAlbumPlace, from: Pick<KnownPlace, "disputed" | "releases">) => {
      const numbered = known.trackNumber === null ? more : known;
      known = {
        ...known,
        trackNumber: numbered.trackNumber,
        discNumber: numbered.discNumber,
        year: known.year ?? more.year,
        disputed: from.disputed,
        releases: from.releases,
      };
    };
    if (song.videoId && lacking()) {
      const own = yield* ownVideoPlace(song.videoId, song);
      if (own !== null) known = { ...known, own: own.release };
      if (own?.place) add(own.place, NO_PLACE);
    }
    if (health && lookup.album !== null && lacking() && albumSearchesOpen()) {
      const found = yield* albumSearchPlace(lookup);
      add(found, found);
      known = { ...known, listing: found.listing };
    }
    return known;
  });

/** [song] as if its file already had the [known] place: what is still to look up. */
const withPlace = (song: TaggableSong, known: YtAlbumPlace): TaggableSong => ({
  ...song,
  trackNumber: song.trackNumber || known.trackNumber,
  year: song.year || known.year,
});

/** [found] with the [release] the song was found on: whole when the song moves there, else its gaps. */
const withRelease = <A extends FoundTags>(found: A, release: SongReleasePlace): A => {
  // A cover found for the old album isn't the new one's.
  if (release.album !== undefined) return { ...found, ...release, coverUrl: undefined };
  const numbered = found.trackNumber === null ? release : found;
  return {
    ...found,
    trackNumber: numbered.trackNumber,
    discNumber: numbered.discNumber,
    year: found.year ?? release.year,
  };
};

/** A song with nothing yet (a download being tagged): everything is looked up. */
const HAS_NOTHING: IndexedTags = {
  hasLyrics: false,
  genre: null,
  trackNumber: null,
  year: null,
  explicit: "unknown",
};

/**
 * Looks [song] up online for what a song that [has] these lacks (Core's
 * `fixLookups`): its lyrics on LRCLIB (synced preferred) and, on Deezer, its
 * year, its track number on its album and whether it's explicit
 * (the matched track's flag, from the search itself), matched by Core. Its [genre]
 * is decided from every source before this (`confirmedGenre`; null: not asked). A
 * service whose answer couldn't fill anything isn't asked. Only the title,
 * artist, album and length are sent. Each service is settled on its own, so
 * lyrics found survive Deezer failing and the other way round (Core's
 * `settledTags`). Finding nothing is all nulls; fails with `LookupFailed`
 * only when no service asked answered, and with `LookupsOff` (sending
 * nothing) when Settings turned lookups off.
 */
export const lookUpLyricsAndGenre = (
  song: SongLookup,
  has: IndexedTags = HAS_NOTHING,
  health = false,
  genre: TagLookup<string | null> | null = null,
): Effect.Effect<FoundTags & { readonly instrumental?: true }, LookupFailed | LookupsOff> => {
  if (!lyricsAndGenreLookupsEnabled()) return Effect.fail(new LookupsOff());
  const ask = fixLookups(has);
  return Effect.all(
    [
      ask.lyrics ? searchLyrics(song, health) : Effect.succeed(null),
      ask.deezer ? searchDeezer(song, has, health) : Effect.succeed(null),
    ],
    { concurrency: "unbounded" },
  ).pipe(
    Effect.flatMap(([answer, deezer]) => {
      const instrumental = answer?.ok === true && answer.value === INSTRUMENTAL;
      const lyrics: TagLookup<FoundLyrics | null> | null =
        answer?.ok !== true
          ? answer
          : { ok: true, value: answer.value === INSTRUMENTAL ? null : answer.value };
      const found = settledTags(lyrics, deezer, genre);
      return found === null
        ? Effect.fail(
            new LookupFailed({
              cause: "No service answered",
              services: fixServices(has),
            }),
          )
        : Effect.succeed(instrumental ? { ...found, instrumental } : found);
    }),
  );
};

const NOTHING_WRITTEN: TagWriteReport = {
  lyrics: "none",
  genre: "none",
  trackNumber: "none",
  year: "none",
  explicit: "none",
};

/** What a native tag write answered, or how it failed. */
const wroteTags = <A extends object>(
  write: () => Promise<A | NativeTagWriteFailed>,
): Effect.Effect<A, TagWriteFailed> =>
  Effect.gen(function* () {
    const written = yield* Effect.tryPromise({
      try: write,
      catch: (cause) => new TagWriteFailed({ cause, step: null, file: null }),
    });
    if (!("failed" in written)) return written;
    const { step, exception, message, fileExists, fileBytes } = written.failed;
    return yield* new TagWriteFailed({
      cause: new NativeTagWriteError(exception, message),
      step,
      file: { exists: fileExists, bytes: fileBytes },
    });
  });

/**
 * Brings the index entry of the file at [path] up to date with the tags [written], and has
 * [announce] tell the lists. Failing, it is logged: the file has its new tags, and the next scan
 * indexes them.
 */
const indexWritten = (
  path: string,
  written: Pick<NativeTagWrite, "track" | "artwork" | "reindexFailed">,
  origin: TagWriteOrigin,
  announce: (trackIds?: readonly number[]) => void,
): Effect.Effect<void, never, LibraryStore> =>
  Effect.gen(function* () {
    if (written.reindexFailed != null)
      logTagWriteFailure(
        path,
        origin,
        new TagWriteFailed({
          cause: new NativeTagWriteError(
            written.reindexFailed.exception,
            written.reindexFailed.message,
          ),
          step: "reindex",
          file: null,
        }),
      );
    if (written.track !== null) {
      const store = yield* LibraryStore;
      let saved: readonly number[] | undefined;
      // Drops the genre (or album, artists) no song has any more, by index (#1661).
      yield* store
        .saveTagEdit(
          [toIndexedTrack(written.track)],
          written.artwork === null ? [] : [toIndexedArtwork(written.artwork)],
        )
        .pipe(
          Effect.tap(({ starred, trackIds }) =>
            Effect.sync(() => {
              saved = trackIds;
              publishSavedStars(starred);
            }),
          ),
          Effect.ensuring(Effect.sync(() => announce(saved))),
          // The file has its new tags; the next scan brings the index up to date.
          Effect.catch((cause) =>
            Effect.sync(() =>
              logTagWriteFailure(
                path,
                origin,
                new TagWriteFailed({ cause, step: "reindex", file: null }),
              ),
            ),
          ),
        );
    }
  });

/**
 * Writes [found] into the file at [path], replacing its lyrics and genre (a
 * format without tag writing gets a sidecar `.lrc`) and filling in its track
 * number, disc, year, advisory tag (Core's `advisoryTag`) and cover (the file
 * keeps any it has), then brings its index entry up to date so Genres, Search, the
 * album page, the Lyrics view and the E badge show the new values without a
 * rescan. Finding nothing leaves the file untouched. [announce] tells the
 * lists of the updated entry (its track, once saved): an edit by default; a download's
 * fill-in noting it changed the file (`fillInLyricsAndGenre`). A failure is logged with
 * why (Core's `tagWriteFailureLine`: the step, the file, the song's [origin]
 * and the native exception); an index update failing is logged and left to
 * the next scan. With [keepOwn], lyrics or a genre the file turns out to have (tagged by another
 * app since the last scan) stay too.
 */
export const writeLyricsAndGenre = (
  path: string,
  found: FoundTags,
  origin: TagWriteOrigin,
  announce: (trackIds?: readonly number[]) => void = libraryEdited,
  keepOwn = false,
): Effect.Effect<TagWriteReport, TagWriteFailed, LibraryStore> =>
  Effect.gen(function* () {
    const { lyrics, genre, trackNumber, discNumber, year } = found;
    const advisory = advisoryTag(found.explicit);
    const coverUrl = found.coverUrl ?? null;
    const album = found.album ?? null;
    const albumArtist = found.albumArtist ?? null;
    if (
      lyrics === null &&
      genre === null &&
      trackNumber === null &&
      year === null &&
      advisory === null &&
      coverUrl === null &&
      album === null
    )
      return NOTHING_WRITTEN;
    const written = yield* wroteTags(() =>
      WaveNative.writeLyricsAndGenre(
        path,
        lyrics?.text ?? null,
        genre,
        trackNumber,
        // The disc goes with the number it belongs to.
        trackNumber === null ? null : discNumber,
        year,
        advisory,
        coverUrl === null && album === null && !keepOwn
          ? null
          : {
              coverUrl,
              album,
              albumArtist,
              replaceCover: found.replaceCover === true,
              // Only when asked: an APK from before it knows no such field.
              ...(keepOwn ? { keepOwn } : {}),
            },
      ),
    );
    if (written.coverMissed === true) lose("cover");
    if (written.lyrics !== "none") lyricsWritten(path);
    yield* indexWritten(path, written, origin, announce);
    return {
      lyrics: written.lyrics,
      genre: written.genre,
      trackNumber: written.trackNumber,
      year: written.year,
      explicit: written.explicit,
      cover: written.cover,
      album: written.album,
    };
  }).pipe(
    Effect.tapError((failure) => Effect.sync(() => logTagWriteFailure(path, origin, failure))),
  );

/**
 * Replaces the genres of the file at [path] with [genres], only while it has exactly [expected],
 * and updates its index entry: Wave replacing one on its own, or the [undo] of that, which is
 * asked for and so written even with no room for a copy. It never fails: a write that did is
 * logged with why.
 */
export const writeSongGenres = (
  path: string,
  genres: readonly string[],
  expected: readonly string[],
  undo: boolean,
): Effect.Effect<GenreWrite, never, LibraryStore> => {
  const origin = undo ? "genreUndo" : "genreUpdate";
  return Effect.gen(function* () {
    const written = yield* wroteTags(async () => {
      const wrote = await WaveNative.replaceGenres?.(path, genres, expected, undo);
      if (wrote === undefined) throw new Error("This APK can't replace genres");
      return wrote;
    });
    yield* indexWritten(path, written, origin, libraryEdited);
    return written.genre === "tags" ? "written" : written.genre === "none" ? "kept" : "failed";
  }).pipe(
    Effect.catchTag("TagWriteFailed", (failure) =>
      Effect.sync((): GenreWrite => {
        logTagWriteFailure(path, origin, failure);
        return noRoom(failure) ? "noRoom" : "failed";
      }),
    ),
  );
};

/** Logs a lookup ([what], from [service]) that failed, with why (Core's `lookupFailureLine`). */
export const logLookupFailure = (what: string, service: LookupService, cause: unknown): void =>
  console.warn(`[wave] ${lookupFailureLine(what, service, cause)}`);

const logTagWriteFailure = (path: string, origin: TagWriteOrigin, failure: TagWriteFailed): void =>
  console.warn(
    `[wave] ${tagWriteFailureLine({ path, origin, step: failure.step, file: failure.file, cause: failure.cause })}`,
  );

/** What is added when nothing is written but lyrics. */
const NOTHING_ELSE = {
  genre: null,
  trackNumber: null,
  discNumber: null,
  year: null,
  explicit: "unknown",
} as const;

/**
 * Writes [lyrics] found online into the file at [path] as Fix Song writes
 * them (its tags, or a sidecar `.lrc` for a format without tag writing),
 * and nothing else. The Lyrics view's search for a Library song.
 */
export const writeFoundLyrics = (
  path: string,
  lyrics: FoundLyrics,
): Effect.Effect<TagWriteReport, TagWriteFailed, LibraryStore> =>
  writeLyricsAndGenre(path, { lyrics, ...NOTHING_ELSE }, "lyricsSearch");

/**
 * The genre to write into the file at [path], which has none: the one Wave's sources confirm
 * (`confirmedTrackGenre`, the same decision as the genre pass'), asked online only with [lookUp].
 * Null when there is none or it is only probable; a failed lookup when a source that had to be
 * asked didn't answer. [announce] hears the Library songs the decision changed.
 */
const confirmedGenre = (
  path: string,
  lookUp: boolean,
  announce: (trackIds: readonly number[]) => void,
): Effect.Effect<TagLookup<string | null>, never, LibraryStore> =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    return yield* store.confirmedGenre({
      path,
      lookUp: () => lookUp && lyricsAndGenreLookupsEnabled(),
      edited: ({ trackIds, videoIds }) => {
        if (trackIds.length > 0) announce(trackIds);
        if (videoIds.length > 0) streamedGenresEdited();
      },
      failed: (source, cause) =>
        console.warn(`[wave] Fix Song's ${source} genre lookup failed`, cause),
    });
  }).pipe(
    Effect.catch((cause) =>
      Effect.sync(() => {
        console.warn(`[wave] couldn't decide ${path}'s genre`, cause);
        return { ok: false } as const;
      }),
    ),
    Effect.tap(({ ok }) => Effect.sync(() => (ok ? undefined : lose("genre")))),
  );

/** How Fix Song goes about one song. */
interface FixSongOptions {
  /** Library Health's search, wider than a plain Fix Song's. */
  readonly health?: boolean;
  /** Whether its genre is asked for online, not only taken from what Wave knows. */
  readonly lookUpGenre?: boolean;
  /** Wave fixing on its own: only what the file lacks. */
  readonly fillOnly?: boolean;
  /** Hears of a write that filled something, even when the fix is interrupted. */
  readonly onWritten?: ((outcome: SongTagOutcome) => void) | undefined;
}

/**
 * Fix Song for one song: looks up what it lacks and writes only that (Core's
 * `missingTags`), never replacing (unless Library Health moves the song to its album) lyrics, a genre, a track number, a year, an
 * explicit flag or a cover it has. A song with nothing missing (Core's `canFixSong`) makes no request. A
 * failure is an outcome (the file is left as it was; a failed write is logged
 * with the song's [origin]); only `LookupsOff` fails. With [fillOnly] (Wave fixing on its own) the
 * song never moves to another album, and whatever its file has stays.
 */
const fixSong = (
  song: TaggableSong,
  origin: TagWriteOrigin,
  announce?: (trackIds?: readonly number[]) => void,
  how?: FixSongOptions,
): Effect.Effect<SongFix, LookupsOff, LibraryStore> =>
  Effect.suspend(() => {
    const before = { ...lost };
    return Effect.map(lookUpAndWrite(song, origin, announce, how), (outcome) => ({
      outcome,
      answered: missingProblems(song).filter((problem) => lost[problem] === before[problem]),
    }));
  });

const lookUpAndWrite = (
  song: TaggableSong,
  origin: TagWriteOrigin,
  announce: (trackIds?: readonly number[]) => void = libraryEdited,
  { health = false, lookUpGenre = true, fillOnly = false, onWritten }: FixSongOptions = {},
): Effect.Effect<SongTagOutcome, LookupsOff, LibraryStore> =>
  Effect.gen(function* () {
    const lookup = canFixSong(song) ? songLookup(song) : null;
    if (lookup === null) return { kind: "notFound" } as const;
    if (!lyricsAndGenreLookupsEnabled()) return yield* new LookupsOff();
    const genre =
      health && song.genreReplacement
        ? ({ ok: true, value: song.genreReplacement } as const)
        : songLacks(song).genre
          ? yield* confirmedGenre(song.path, lookUpGenre, announce)
          : null;
    const place = yield* knownPlace(song, lookup, health);
    const looked: FoundTags & { readonly instrumental?: true } = yield* lookUpLyricsAndGenre(
      lookup,
      withPlace(song, place),
      health,
      genre,
    ).pipe(
      // What is already known is written even when nothing else answered.
      Effect.catchTag("LookupFailed", (failed) =>
        place.trackNumber !== null || place.year !== null
          ? Effect.succeed({ ...NOTHING_ELSE, lyrics: null })
          : Effect.fail(failed),
      ),
    );
    // What the album's releases disagree on stays missing: no other source knows which is the file's.
    const { disputed } = place;
    const numbered = place.trackNumber === null && !disputed.trackNumber ? looked : place;
    const albumYear = disputed.year
      ? null
      : (looked.year ?? uncontestedAlbumYear(lookup.album, looked.editionYear, place.releases));
    let answered = {
      ...looked,
      trackNumber: numbered.trackNumber,
      discNumber: numbered.discNumber,
      year: place.year ?? albumYear,
    };
    if (
      health &&
      lookup.album !== null &&
      !disputed.trackNumber &&
      !disputed.year &&
      lacksAlbumPlace(withPlace(song, answered)) &&
      ytMusicEnabled() &&
      albumSearchesOpen()
    ) {
      // A number Deezer gave is its place on its own album: the song stays there.
      const listing = looked.trackNumber === null ? place.listing : "with";
      const found = yield* songSearchPlace(
        lookup,
        { ...place, listing },
        song.trackNumber || answered.trackNumber,
      );
      if (found !== null && !(fillOnly && found.album !== undefined))
        answered = withRelease(answered, found);
    }
    if (
      health &&
      !song.hasLyrics &&
      !answered.lyrics &&
      song.videoId &&
      ytMusicEnabled() &&
      lyricsAndGenreLookupsEnabled()
    ) {
      // Only the file's own video. Never search for a similarly named upload.
      const lyrics = yield* ytMusicLyrics(song.videoId).pipe(
        Effect.catch(() =>
          Effect.sync(() => {
            lose("lyrics");
            return null;
          }),
        ),
      );
      if (lyrics) answered = { ...answered, lyrics };
    }
    // A music video downloaded as a song whose album Deezer doesn't have: asked no more (#1952).
    if (videoAlbumNotFound(song, answered))
      yield* (yield* LibraryStore)
        .videoAlbumNotFound(song.path)
        .pipe(
          Effect.catch((cause) =>
            Effect.sync(() =>
              console.warn(`[wave] couldn't note ${song.path}'s album lookup`, cause),
            ),
          ),
        );
    const found = missingTags(
      answered,
      health && song.genreReplacement ? { ...song, genre: null } : song,
    );
    const write = writeLyricsAndGenre(song.path, found, origin, announce, fillOnly).pipe(
      Effect.map((written) => songTagOutcome(found, written)),
      Effect.tap((outcome) =>
        Effect.sync(() => (outcome.kind === "updated" ? onWritten?.(outcome) : undefined)),
      ),
    );
    // Wave's own fix is given up while it looks up, never between the file and its index entry.
    const outcome = yield* fillOnly ? Effect.uninterruptible(write) : write;
    return answered.instrumental && answered.lyrics === null && outcome.kind !== "failed"
      ? { ...outcome, instrumental: true as const }
      : outcome;
  }).pipe(
    Effect.catchTags({
      LookupFailed: ({ services }) =>
        Effect.succeed<SongTagOutcome>({
          kind: "failed",
          reason: "lookup",
          ...(services === undefined ? {} : { services }),
        }),
      TagWriteFailed: (failure) =>
        Effect.succeed<SongTagOutcome>({
          kind: "failed",
          reason: "write",
          ...(noRoom(failure) ? { noRoom: true } : {}),
        }),
    }),
  );

/**
 * Fix Song on a song just added to the Library (a download, or a quality
 * replacement's new copy: [origin], Core's `downloadTagWriteOrigin`),
 * quietly: it gets what its file still lacks, its genre only when Wave already knows it.
 * Never fails: a song left incomplete can still be fixed from its menu. Its import's Tracks
 * ([landedIds]) wait for it, so the song and what it writes reach the lists
 * as one change (`songsFilledIn`, once it's done, whatever it wrote). A
 * failed write is logged with why (`writeLyricsAndGenre`); a failed
 * lookup, by each service's line and this. Once it's done, whatever it wrote,
 * the file goes to Android's media scanner with its next batch, along with
 * the file it replaced (`downloadFilledIn`), so other apps scan it once.
 */
export const fillInLyricsAndGenre = (
  song: TaggableSong,
  origin: TagWriteOrigin,
  landedIds: readonly number[],
): Effect.Effect<void, never, LibraryStore> => {
  // Told once the saved entry is up to date: the file changed.
  let wrote = false;
  const noteWrite = () => {
    wrote = true;
  };
  // The song waits for this to show: the genre pass asks about its genre later.
  return fixSong(song, origin, noteWrite, { lookUpGenre: false }).pipe(
    Effect.flatMap(({ outcome }) =>
      Effect.sync(() => {
        if (outcome.kind === "failed" && outcome.reason === "lookup")
          console.warn(`[wave] couldn't fill in ${song.path} (lookup)`);
      }),
    ),
    Effect.catch((error) =>
      Effect.sync(() => console.warn(`[wave] couldn't fill in ${song.path}`, error)),
    ),
    Effect.ensuring(Effect.sync(() => songsFilledIn(landedIds, { wrote }))),
    // Unasked, the file is scanned all the same a minute after it was published.
    Effect.ensuring(Effect.promise(() => WaveNative.downloadFilledIn(song.path).catch(() => {}))),
  );
};

/**
 * The least time one song takes in a run: keeps Deezer's requests under its
 * rate limit (50 every 5 seconds) with up to three per song (search, album,
 * tracklist; the explicit flag comes with the search).
 */
const SONG_MIN_MS = 400;

/** [fix], taking no less than `SONG_MIN_MS`. */
const spaced = <A, E, R>(fix: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  Effect.gen(function* () {
    const startedAt = Date.now();
    const done = yield* fix;
    const spent = Date.now() - startedAt;
    if (spent < SONG_MIN_MS) yield* Effect.sleep(SONG_MIN_MS - spent);
    return done;
  });

/**
 * Library Health's fix of one song as Wave makes it on its own, filling only what [song] (Core's
 * `fillingOnly`) lacks. Interrupted, it stops looking up but finishes a write, which [onWritten]
 * hears.
 */
export const fixSongAlone = (
  song: TaggableSong,
  onWritten?: (outcome: SongTagOutcome) => void,
): Effect.Effect<SongFix, LookupsOff, LibraryStore> =>
  spaced(fixSong(song, "fixSong", undefined, { health: true, fillOnly: true, onWritten }));

/**
 * Fix Song on [songs], one after another, calling [onResult] as each is done.
 * Stops early (`unreachable`) when LRCLIB and Deezer can't be reached (Core's
 * `lookupsUnreachable`); interrupt it to cancel.
 */
export const fixEachSong = <S extends TaggableSong>(
  songs: readonly S[],
  onResult: (song: S, outcome: SongTagOutcome, answered: SongFix["answered"]) => void,
  healthPaths?: ReadonlySet<string>,
): Effect.Effect<"done" | "unreachable", LookupsOff, LibraryStore> =>
  Effect.gen(function* () {
    const outcomes: SongTagOutcome[] = [];
    for (const song of songs) {
      const id = song.id;
      const before: HealthSong | null =
        id === undefined || healthMarks.get().size === 0
          ? null
          : yield* (yield* LibraryStore).libraryHealthSongsWithIds([id]).pipe(
              Effect.map(([row]) => row ?? null),
              Effect.catch(() => Effect.succeed(null)),
            );
      const fix = fixSong(song, "fixSong", undefined, {
        health: healthPaths?.has(song.path) === true,
      });
      yield* spaced(
        Effect.tap(fix, ({ outcome, answered }) =>
          Effect.flatMap(
            before !== null && id !== undefined && outcome.kind === "updated"
              ? Effect.gen(function* () {
                  const [after] = yield* (yield* LibraryStore).libraryHealthSongsWithIds([id]);
                  if (after === undefined) return;
                  const marks = healthMarks.get();
                  if (marks.size === 0) return;
                  const carried = carryHealthMarks(marks, before, after);
                  if (carried !== marks) healthMarks.set(carried);
                }).pipe(Effect.catch(() => Effect.void))
              : Effect.void,
            () =>
              Effect.sync(() => {
                outcomes.push(outcome);
                onResult(song, outcome, answered);
              }),
          ),
        ),
      );
      if (lookupsUnreachable(outcomes)) return "unreachable" as const;
    }
    return "done" as const;
  });
