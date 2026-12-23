/**
 * Search's recent searches (docs/spec.md, story 50): the texts searched and the artists, albums
 * and songs opened from the results (#2662), in one list, newest first.
 *
 * An opened result keeps what its row draws and what finds it again: the Library id it had, its
 * names and its YouTube Music id. The Library never gives an id to another row, so the id finds it
 * first, and the names find it if it left and came back. An album's id is its title and artist's
 * for good. A song's is its file's, and a file can be replaced by another song's under the same
 * path, so its row is checked (`isOpenedSong`).
 */
import { followArtistKey } from "./followedArtists.ts";
import { UNKNOWN_ARTIST } from "./library.ts";
import type { PageTap } from "./pageDestination.ts";
import { normalizeSearchText } from "./search.ts";
import { recordingMatches, SAME_LENGTH_MS, type LibrarySongKey, type YtSong } from "./ytMusic.ts";

/** The cover an opened result's row showed: its files on this phone, or an address online. */
export interface OpenedCover {
  readonly thumbPath: string | null;
  readonly artworkPath: string | null;
  readonly imageUrl: string | null;
}

export interface OpenedArtist extends OpenedCover {
  readonly kind: "artist";
  readonly name: string;
  /** Their YouTube Music page (`UC…`), when known. */
  readonly browseId: string | null;
}

export interface OpenedAlbum extends OpenedCover {
  readonly kind: "album";
  readonly title: string;
  /** The credit its row shows. */
  readonly artist: string;
  /** Each artist it credits. */
  readonly artists: readonly string[];
  readonly year: number | null;
  readonly songCount: number | null;
  /** The Library album it was; null for one of YouTube Music. */
  readonly libraryId: number | null;
  /** Its YouTube Music page (`MPREb_…`), when known. */
  readonly browseId: string | null;
}

export interface OpenedLibrarySong extends OpenedCover {
  readonly kind: "song";
  readonly source: "library";
  readonly libraryId: number;
  readonly title: string;
  /** The credit its row shows. */
  readonly artist: string;
  /** Each artist it credits. */
  readonly artists: readonly string[];
  readonly album: string | null;
  /** 0 when the file's length couldn't be read. */
  readonly durationMs: number;
  readonly explicit: boolean;
  /** The YouTube video it was downloaded from, when known. */
  readonly videoId: string | null;
}

export type OpenedSong =
  | OpenedLibrarySong
  /** A song of YouTube Music, whole: with whatever else the app's own row has of it. */
  | { readonly kind: "song"; readonly source: "stream"; readonly song: YtSong };

/** An artist, album or song opened from Search's results. */
export type OpenedResult = OpenedArtist | OpenedAlbum | OpenedSong;

/** A row of the recent searches; [at] is when it was searched or opened (epoch ms). */
export type RecentEntry =
  | { readonly kind: "text"; readonly query: string; readonly at: number }
  | { readonly kind: "opened"; readonly result: OpenedResult; readonly at: number };

/** How many recent searches are kept, texts and opened results together. */
export const RECENT_SEARCHES = 10;

/** [text] as rows are told apart: its search key, or itself when it has no letters or digits. */
const keyOf = (text: string): string => normalizeSearchText(text) || text;
const artistKey = (name: string): string => followArtistKey(name) || name;

/** A song as matching sees it, whichever side it came from. */
const songKey = (
  song: OpenedSong,
): Pick<YtSong, "title" | "artists" | "durationMs"> & {
  readonly libraryId: number | null;
  readonly videoId: string | null;
} =>
  song.source === "stream"
    ? { ...song.song, libraryId: null }
    : { ...song, artists: [song.artist] };

/**
 * Whether the Library's [row] is the song that was opened. Its names say so as matching compares
 * them, or as written where matching reads nothing (no artist tag, a name of symbols), with its
 * length: exactly the same when an untagged song is under another id, as its names say little. The
 * row still under its id is also that song with its length untouched, whatever its names: Edit
 * Song and Fix Song change the tags and never the audio, while another song's file in its place
 * has a length of its own.
 */
export const isOpenedSong = (
  song: OpenedSong,
  row: LibrarySongKey & { readonly id: number | null },
): boolean => {
  const { libraryId, title, artists, durationMs } = songKey(song);
  const sameId = libraryId !== null && libraryId === row.id;
  const known = durationMs !== null && durationMs > 0 && row.durationMs > 0;
  if (sameId && known && durationMs === row.durationMs) return true;
  if (recordingMatches(row, { title, artists, durationMs })) return true;
  if (row.title !== title || row.artist !== artists.join(", ")) return false;
  if (!sameId && row.artist === UNKNOWN_ARTIST) return known && durationMs === row.durationMs;
  return !known || Math.abs(durationMs - row.durationMs) <= SAME_LENGTH_MS;
};

/** Whether [a] and [b] are the same thing opened twice, from the Library or online. */
const sameResult = (a: OpenedResult, b: OpenedResult): boolean => {
  if (a.kind === "artist" && b.kind === "artist")
    return a.browseId !== null && b.browseId !== null
      ? a.browseId === b.browseId
      : artistKey(a.name) === artistKey(b.name);
  if (a.kind === "album" && b.kind === "album") {
    if (a.libraryId !== null && a.libraryId === b.libraryId) return true;
    if (a.browseId !== null && b.browseId !== null) return a.browseId === b.browseId;
    const credited = new Set(a.artists.map(artistKey));
    return (
      keyOf(a.title) === keyOf(b.title) &&
      b.artists.some((name) => credited.has(artistKey(name))) &&
      (a.year === null || b.year === null || a.year === b.year)
    );
  }
  if (a.kind === "song" && b.kind === "song") {
    const [one, other] = [songKey(a), songKey(b)];
    if (one.videoId !== null && one.videoId === other.videoId) return true;
    return isOpenedSong(b, {
      id: one.libraryId,
      title: one.title,
      artist: one.artists.join(", "),
      durationMs: one.durationMs ?? 0,
    });
  }
  return false;
};

const sameEntry = (a: RecentEntry, b: RecentEntry): boolean =>
  a.kind === "text"
    ? b.kind === "text" && normalizeSearchText(a.query) === normalizeSearchText(b.query)
    : b.kind === "opened" && sameResult(a.result, b.result);

/**
 * Adds [entry] to the recent searches, newest first. A search made again (ignoring case, accents
 * and punctuation) moves to the top with its newest spelling, and a result opened again with its
 * newest cover. A text without letters or digits isn't kept: the list comes back as it was. The
 * others are left as they are, so a text submitted before its result was opened stays. The new
 * row's time is later than every other's, whatever the clock did.
 */
export const rememberRecent = <E extends RecentEntry>(
  recent: readonly E[],
  entry: RecentEntry,
): readonly (E | RecentEntry)[] => {
  if (entry.kind === "text" && normalizeSearchText(entry.query) === "") return recent;
  const at = recent.reduce((latest, other) => Math.max(latest, other.at + 1), entry.at);
  const added: RecentEntry =
    entry.kind === "text"
      ? { ...entry, at, query: entry.query.replace(/\s+/g, " ").trim() }
      : { ...entry, at };
  return [added, ...recent.filter((other) => !sameEntry(other, entry))].slice(0, RECENT_SEARCHES);
};

/**
 * The recent searches once Undo puts [cleared] back: after those made [since], each once (as
 * `rememberRecent` compares them) and no more than are kept. Both come newest first.
 */
export const restoreRecent = <E extends RecentEntry>(
  since: readonly E[],
  cleared: readonly E[],
): readonly E[] =>
  [...since, ...cleared.filter((entry) => !since.some((newer) => sameEntry(newer, entry)))].slice(
    0,
    RECENT_SEARCHES,
  );

/** The tap on an opened artist or album, for `pageDestination` to say which page it opens now. */
export const openedPageTap = (result: OpenedArtist | OpenedAlbum): PageTap =>
  result.kind === "artist"
    ? {
        kind: "artist",
        name: result.name,
        browseId: result.browseId,
        // Only a Library row has no YouTube Music page of its own.
        ofLibrary: result.browseId === null,
      }
    : {
        kind: "album",
        title: result.title,
        artists: result.artists,
        year: result.year,
        songCount: result.songCount,
        libraryId: result.libraryId,
        browseId: result.browseId,
      };

/** The opened song as YouTube Music streams it once it left the Library; null when its video isn't known. */
export const openedStream = (song: OpenedLibrarySong): YtSong | null =>
  song.videoId === null
    ? null
    : {
        videoId: song.videoId,
        title: song.title,
        artists: song.artists,
        album: song.album,
        durationMs: song.durationMs === 0 ? null : song.durationMs,
        artworkUrl: null,
        explicit: song.explicit,
      };

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null;
const isText = (value: unknown): value is string => typeof value === "string";
const isTexts = (value: unknown): boolean => Array.isArray(value) && value.every(isText);
const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const orNull = (value: unknown, is: (value: unknown) => boolean): boolean =>
  value === null || is(value);

const hasCover = (value: Fields): boolean =>
  orNull(value.thumbPath, isText) &&
  orNull(value.artworkPath, isText) &&
  orNull(value.imageUrl, isText);

const isStream = (value: unknown): boolean =>
  isFields(value) &&
  isText(value.videoId) &&
  isText(value.title) &&
  isTexts(value.artists) &&
  orNull(value.album, isText) &&
  orNull(value.durationMs, isNumber) &&
  orNull(value.artworkUrl, isText) &&
  typeof value.explicit === "boolean";

const isResult = (value: unknown): boolean => {
  if (!isFields(value)) return false;
  switch (value.kind) {
    case "artist":
      return isText(value.name) && orNull(value.browseId, isText) && hasCover(value);
    case "album":
      return (
        isText(value.title) &&
        isText(value.artist) &&
        isTexts(value.artists) &&
        orNull(value.year, isNumber) &&
        orNull(value.songCount, isNumber) &&
        orNull(value.libraryId, isNumber) &&
        orNull(value.browseId, isText) &&
        hasCover(value)
      );
    case "song":
      return value.source === "stream"
        ? isStream(value.song)
        : value.source === "library" &&
            isNumber(value.libraryId) &&
            isText(value.title) &&
            isText(value.artist) &&
            isTexts(value.artists) &&
            orNull(value.album, isText) &&
            isNumber(value.durationMs) &&
            typeof value.explicit === "boolean" &&
            orNull(value.videoId, isText) &&
            hasCover(value);
    default:
      return false;
  }
};

/** An opened result from the JSON text it is stored as; null for any other text. */
export const readOpenedResult = (text: string): OpenedResult | null => {
  try {
    const value: unknown = JSON.parse(text);
    return isResult(value) ? (value as OpenedResult) : null;
  } catch {
    return null;
  }
};
