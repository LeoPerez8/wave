/**
 * Where a song goes when its own album gave it no track number or year (docs/spec/library-health.md,
 * "Songs fixed on this device"): from the releases a search for the song itself found, and from the
 * release of the file's own video. A number and a year always come from one release, so a song whose
 * album tag isn't a release that has it goes on the one that does, tag included.
 */
import { artistPhotoName } from "./artistPhoto.ts";
import { splitCredit } from "./credits.ts";
import {
  healthSearch,
  isSameAlbumName,
  isSameEdition,
  titleName,
  type SongLookup,
} from "./lyricsAndGenre.ts";
import { recordingVersionMarkers, sharesArtist } from "./recordingMatch.ts";
import type { YtAlbum } from "./ytDownload.ts";
import { joinArtists, type YtSong } from "./ytMusic.ts";

/** The song on one of its releases. */
export interface SongRelease {
  readonly title: string;
  readonly artist: string;
  /** 0 when unknown. */
  readonly durationMs: number;
  readonly album: string;
  readonly albumArtist: string;
  readonly year: number | null;
  readonly trackNumber: number | null;
  readonly discNumber: number | null;
}

/** What to write: with [album], the song moves there and takes its artist, number and year. */
export interface SongReleasePlace {
  readonly album?: string;
  readonly albumArtist?: string;
  readonly trackNumber: number | null;
  readonly discNumber: number | null;
  readonly year: number | null;
}

/** How close two lengths are one recording's. */
const SAME_RECORDING_MS = 3000;
/** How close a live recording whose file doesn't say so must be. */
const UNSAID_LIVE_MS = 2000;
/** How close a track of the song's own album must be when its title is spelled differently. */
const RESPELLED_MS = 1000;
/** How close a cut must be on an album named like the song's, whose name says another edition. */
const SAME_ALBUM_CUT_MS = 10_000;

/** Words that say what kind of release an album is, not which one. */
const RELEASE_WORDS = new Set(
  "a the o os as album disco ep single mini live ao vivo deluxe edition".split(" "),
);

/** An album's name as its telling words, without its artist's. */
const albumWords = (album: string, artist: string): string => {
  const artists = new Set(splitCredit(artist).flatMap(wordsOf));
  return wordsOf(album.replace(/[°º]/gu, "").replace(/[^\p{L}\p{N}]+/gu, " "))
    .filter(
      (word) =>
        !RELEASE_WORDS.has(word) && !artists.has(word) && !/^\d+(?:st|nd|rd|th)$/u.test(word),
    )
    .join(" ");
};

/** Whether two album names are one album's, written differently. */
const isAlikeAlbum = (song: SongLookup, album: string): boolean => {
  if (song.album === null) return false;
  if (isSameAlbumName(song.album, album)) return true;
  const own = albumWords(song.album, song.artist);
  return own !== "" && own === albumWords(album, song.artist);
};

/** An artist credit without its notes in brackets: a name in another script. */
const bareCredit = (artist: string): string =>
  artist.replace(/\s*\([^)]*\)/gu, "").trim() || artist;

const isSongsArtist = (song: SongLookup, artist: string): boolean =>
  sharesArtist(artist, song.artist) || sharesArtist(bareCredit(artist), bareCredit(song.artist));

const wordsOf = (text: string): string[] => artistPhotoName(text).match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * A title up to its first note, spacing and symbols aside: "Night 2 (Reprise)" and "Night2". One
 * that has Latin letters is those alone: a title is often given in two scripts at once.
 */
const gluedTitle = (title: string): string => {
  const glued = wordsOf(title.replace(/(?<=\S)\s*[([].*$/u, "")).join("");
  return /\p{Script=Latin}/u.test(glued) ? glued.replace(/[^\p{Script=Latin}\p{N}]/gu, "") : glued;
};

/** Whether [release] has the song [song], any recording of it. */
const isSong = (song: SongLookup, release: Pick<SongRelease, "title" | "artist">): boolean => {
  if (!isSongsArtist(song, release.artist)) return false;
  const { title } = healthSearch(song);
  return (
    titleName(release.title) === titleName(title) ||
    (gluedTitle(title) !== "" && gluedTitle(release.title) === gluedTitle(title))
  );
};

/** Whether [release] is the song on its own album, its title spelled another way: "1, 2 Go", "One, Two Go". */
const isRespelled = (song: SongLookup, release: SongRelease): boolean => {
  const own = new Set(wordsOf(healthSearch(song).title));
  return (
    isSongsArtist(song, release.artist) &&
    isAlikeAlbum(song, release.album) &&
    isSameTitleVersion(song, release) &&
    lengthGap(song, release) <= RESPELLED_MS &&
    wordsOf(release.title).some((word) => word.length > 2 && own.has(word))
  );
};

/** Whether both titles name the same version; the length says the rest. */
const isSameTitleVersion = (song: SongLookup, release: SongRelease): boolean =>
  recordingVersionMarkers(song.title, null).join() ===
  recordingVersionMarkers(release.title, null).join();

/** Whether [release] is live and the song's title just doesn't say so. */
const isUnsaidLive = (song: SongLookup, release: SongRelease): boolean =>
  recordingVersionMarkers(song.title, null).length === 0 &&
  recordingVersionMarkers(release.title, null).join() === "live";

const isSameVersion = (song: SongLookup, release: SongRelease): boolean =>
  recordingVersionMarkers(song.title, song.album).join() ===
  recordingVersionMarkers(release.title, release.album).join();

const lengthGap = (song: SongLookup, release: SongRelease): number =>
  song.durationMs > 0 && release.durationMs > 0
    ? Math.abs(song.durationMs - release.durationMs)
    : Number.POSITIVE_INFINITY;

const first = (releases: readonly SongRelease[], by: (release: SongRelease) => number) =>
  [...releases].sort((a, b) => by(a) - by(b))[0];

/** A reissue, dated by itself: its album is older. */
const REISSUE = /\b(?:re-?master\w*|anniversary)\b/iu;

/**
 * The year a song first came out, from its [releases]: the earliest, unless one of them reissues
 * an album whose first release isn't among them. Null when unknown.
 */
const originalYear = (releases: readonly SongRelease[]): number | null => {
  const dated = releases.flatMap(({ album, year }) => (year === null ? [] : [{ album, year }]));
  if (dated.length === 0) return null;
  const earliest = Math.min(...dated.map(({ year }) => year));
  const unknown = dated.some(
    ({ album, year }) =>
      REISSUE.test(album) &&
      year > earliest &&
      !dated.some((other) => other.year === earliest && isSameAlbumName(other.album, album)),
  );
  return unknown ? null : earliest;
};

/** Whether the song's album is only its own title: a single, or a loose file tagged as one. */
const isNamedAsSong = (song: SongLookup): boolean =>
  song.album !== null && titleName(song.album) === titleName(healthSearch(song).title);

/** What a video's title adds to the artist and the song. */
const VIDEO_WORDS = "official oficial music video clipe videoclipe audio lyric lyrics mv m v".split(
  " ",
);

/** Whether the song's album only repeats its artist, perhaps with the title, as a video's does. */
const isNamedAsArtist = (song: SongLookup): boolean => {
  const words = wordsOf(song.album ?? "");
  const latin = words.filter((word) => /\p{Script=Latin}/u.test(word));
  const album = latin.length > 0 ? latin : words;
  const artist = new Set(wordsOf(song.artist));
  const said = new Set([...artist, ...wordsOf(healthSearch(song).title), ...VIDEO_WORDS]);
  return album.some((word) => artist.has(word)) && album.every((word) => said.has(word));
};

/** [release] as the album the song moves to, when its number and year are both known. */
const movedTo = (release: SongRelease | undefined): SongReleasePlace | null => {
  if (release === undefined || release.trackNumber === null || release.year === null) return null;
  const { album, albumArtist, trackNumber, discNumber, year } = release;
  return { album, albumArtist, trackNumber, discNumber, year };
};

/** How many albums are read for one song. */
const ALBUMS_READ = 4;

/**
 * Which of a song search's [results] to read the album of: those that have [song], one per album,
 * its own album's first.
 */
export const songReleasesToRead = <S extends YtSong & { readonly albumId: string | null }>(
  song: SongLookup,
  results: readonly S[],
): S[] => {
  const albums = new Set<string>();
  const found = results.filter((result) => {
    const release = foundRelease(result, null);
    return (
      result.albumId !== null &&
      result.album !== null &&
      (isSong(song, release) || isRespelled(song, release))
    );
  });
  const own = (result: S) => (isAlikeAlbum(song, result.album ?? "") ? 0 : 1);
  return found
    .sort((a, b) => own(a) - own(b))
    .filter(({ albumId }) => {
      if (albumId === null || albums.has(albumId)) return false;
      albums.add(albumId);
      return true;
    })
    .slice(0, ALBUMS_READ);
};

/** A search [result] as a release, placed by its album's [page]. */
export const foundRelease = (result: YtSong, page: YtAlbum | null): SongRelease => {
  const artist = joinArtists(result.artists);
  const version = recordingVersionMarkers(result.title, null).join();
  const titled = page?.tracks.filter(({ title }) => title === result.title) ?? [];
  const alike =
    page?.tracks.filter(
      ({ title }) =>
        titleName(title) === titleName(result.title) &&
        recordingVersionMarkers(title, null).join() === version,
    ) ?? [];
  const track =
    page?.tracks.find(({ videoId }) => videoId === result.videoId) ??
    [titled, alike].find(({ length }) => length === 1)?.[0];
  return {
    title: result.title,
    artist,
    durationMs: result.durationMs ?? 0,
    album: page?.title ?? result.album ?? "",
    albumArtist: page !== null && page.artists.length > 0 ? joinArtists(page.artists) : artist,
    year: page?.year ?? null,
    trackNumber: track?.trackNumber ?? null,
    discNumber: track?.discNumber ?? null,
  };
};

/**
 * Where [song] goes, or null when nothing says so surely:
 *
 * - on an album of its album's name written another way, its number there;
 * - a song whose album is its own title is that single's track (its first, unless a release of
 *   that name says another), and dates from the first release of the song, whatever this copy is;
 * - the release of the file's [own] video;
 * - for an album tag that only repeats the artist, or an album that doesn't have the song
 *   ([misplaced]), a release with the same recording, the artist's own albums before
 *   compilations, then the earliest; for a repeated artist, failing that, the song's first release.
 */
export const songReleasePlace = (
  song: SongLookup,
  {
    own,
    releases,
    misplaced,
  }: {
    readonly own: SongRelease | null;
    readonly releases: readonly SongRelease[];
    readonly misplaced: boolean;
  },
): SongReleasePlace | null => {
  const found = releases.filter((release) => isSong(song, release));
  const alike = first(
    [
      ...(own === null ? [] : [own]),
      ...found,
      ...releases.filter((release) => isRespelled(song, release)),
    ].filter(
      (release) =>
        release.trackNumber !== null &&
        isAlikeAlbum(song, release.album) &&
        (release === own ||
          lengthGap(song, release) <=
            (isSameTitleVersion(song, release) || isUnsaidLive(song, release)
              ? SAME_ALBUM_CUT_MS
              : SAME_RECORDING_MS)),
    ),
    (release) => (release === own ? -1 : lengthGap(song, release)),
  );
  const versions = found.filter((release) => isSameVersion(song, release));
  if (isNamedAsSong(song)) {
    const single =
      alike ??
      first(
        found.filter(
          (release) => release.trackNumber !== null && isAlikeAlbum(song, release.album),
        ),
        (release) => lengthGap(song, release),
      );
    return {
      trackNumber: single?.trackNumber ?? 1,
      discNumber: single?.discNumber ?? null,
      year: originalYear(versions) ?? own?.year ?? null,
    };
  }
  if (alike !== undefined)
    return {
      trackNumber: alike.trackNumber,
      discNumber: alike.discNumber,
      year: isSameEdition(alike.album, song.album ?? "") ? alike.year : null,
    };

  if (song.album === null) return null;
  if (own !== null) return movedTo(own);
  const named = isNamedAsArtist(song);
  if (!named && !misplaced) return null;
  const placed = found.filter((release) => movedTo(release) !== null);
  const year = (release: SongRelease) => release.year ?? Number.POSITIVE_INFINITY;
  const byArtist = (release: SongRelease) =>
    year(release) + (isSongsArtist(song, release.albumArtist) ? 0 : 10_000);
  const recording = first(
    placed.filter((release) =>
      isSameTitleVersion(song, release)
        ? lengthGap(song, release) <= SAME_RECORDING_MS
        : versions.length === 0 &&
          isUnsaidLive(song, release) &&
          lengthGap(song, release) <= UNSAID_LIVE_MS,
    ),
    byArtist,
  );
  const official = named
    ? first(
        placed.filter((release) => isSameVersion(song, release)),
        byArtist,
      )
    : undefined;
  return movedTo(recording ?? official);
};
