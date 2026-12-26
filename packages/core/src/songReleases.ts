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

/** More than any length gap or year: puts a lesser kind of release after every better one. */
const ANY_LENGTH_MS = 10 * SAME_ALBUM_CUT_MS;
const ANY_YEAR = 10_000;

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

/** Numbers a title may spell out, in English or Portuguese. */
const NUMBERS = new Map(
  [
    ["one", "um", "uma", "i"],
    ["two", "dois", "duas", "ii"],
    ["three", "três", "tres", "iii"],
    ["four", "quatro", "iv"],
    ["five", "cinco", "v"],
    ["six", "seis", "vi"],
    ["seven", "sete", "vii"],
    ["eight", "oito", "viii"],
    ["nine", "nove", "ix"],
    ["ten", "dez", "x"],
  ].flatMap((names, index) => names.map((name) => [name, String(index + 1)] as const)),
);

/** "Part 2", "Pt. B" or "Interlude"; "Part. Lua" and "Part. J Lua" credit a guest. */
const PART = new RegExp(
  `\\b(?:(?:part|parte|pt)\\b\\.?\\s*(\\d+|[ivx]{2,}|${[...NUMBERS.keys()].filter((name) => name.length > 1).join("|")}|[a-z](?=\\s*(?:[^\\p{L}\\p{N}\\s.&]|$)))|(reprise|interlude|commentary|skit))(?![\\p{L}\\p{N}])`,
  "gu",
);

/** Which part of a piece a title names: another part is another song. */
const partOf = (title: string): string =>
  [...title.toLowerCase().matchAll(PART)]
    .map(([, number, piece]) => (number === undefined ? piece : (NUMBERS.get(number) ?? number)))
    .join();

/** Whose edit or mix a title's note says it is: "(Kaito Edit)" and "- Kaito Edit" are "kaito"; null without one. */
const editBy = (title: string): string | null => {
  const [, name] =
    /(?:[([]|\s[-–—]\s)([^()[\]–—]+?)\s+(?:edit|mix|remix|bootleg)\b/iu.exec(title) ?? [];
  return name === undefined ? null : wordsOf(name).join(" ");
};

const isSamePiece = (a: string, b: string): boolean => {
  const [mine, theirs] = [editBy(a), editBy(b)];
  return partOf(a) === partOf(b) && (mine === null || theirs === null || mine === theirs);
};

const isTitled = (song: SongLookup, listed: string): boolean => {
  const { title } = healthSearch(song);
  return (
    isSamePiece(song.title, listed) &&
    (titleName(listed) === titleName(title) ||
      (gluedTitle(title) !== "" && gluedTitle(listed) === gluedTitle(title)))
  );
};

/** Whether [release] has the song [song], any recording of it. */
const isSong = (song: SongLookup, release: Pick<SongRelease, "title" | "artist">): boolean =>
  isSongsArtist(song, release.artist) && isTitled(song, release.title);

/** A title's words, its numbers as digits: "One, Two Go" and "1, 2 Go" share them. */
const spokenWords = (title: string): string[] =>
  wordsOf(titleName(title)).map((word) => NUMBERS.get(word) ?? word);

const isNumber = (word: string): boolean => /\d/u.test(word);

/**
 * Whether [listed] is the song's title with its numbers written another way, or with a stray letter
 * the other lacks. "Plan A" and "Plan B" are two songs.
 */
const isSpokenAlike = (song: SongLookup, listed: string): boolean => {
  const titles = [spokenWords(healthSearch(song).title), spokenWords(listed)];
  const telling = titles.map((words) => words.filter((word) => word.length > 1 || isNumber(word)));
  const mayStray = titles.some((words, index) => words.length === telling[index]?.length);
  const [mine, theirs] = (mayStray ? telling : titles).map((words) => words.join(" "));
  return mine !== "" && mine === theirs && isSamePiece(song.title, listed);
};

/** Whether [release] is the song on its own album, its title spelled another way. */
const isRespelled = (song: SongLookup, release: SongRelease): boolean =>
  isSongsArtist(song, release.artist) &&
  isAlikeAlbum(song, release.album) &&
  isSameTitleVersion(song, release) &&
  lengthGap(song, release) <= RESPELLED_MS &&
  isSpokenAlike(song, release.title);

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

const isLive = ({ title, album }: Pick<SongLookup, "title" | "album">): boolean =>
  recordingVersionMarkers(title, album).includes("live");

const lengthGap = (song: SongLookup, release: SongRelease): number =>
  song.durationMs > 0 && release.durationMs > 0
    ? Math.abs(song.durationMs - release.durationMs)
    : Number.POSITIVE_INFINITY;

/** The one of [releases] with the least [by]; the first given of a tie, both unknown (infinite) too. */
const first = (releases: readonly SongRelease[], by: (release: SongRelease) => number) =>
  releases.reduce<SongRelease | undefined>(
    (best, release) => (best === undefined || by(release) < by(best) ? release : best),
    undefined,
  );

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

const placeOf = ({ trackNumber, discNumber }: SongRelease) => ({ trackNumber, discNumber });

const yearOf = (release: SongRelease) => release.year ?? Number.POSITIVE_INFINITY;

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
 * What a search for the song's album said: YouTube Music doesn't have the album (`missing`), has it
 * without the song (`without`) or with it, sure of its place or not (`with`); null: no answer.
 */
export type AlbumListing = "missing" | "without" | "with" | null;

/**
 * What the [pages] of the albums found for [song]'s album say of it. A live album of that name isn't
 * the album of a song that isn't live.
 */
export const albumListing = (
  song: SongLookup,
  pages: readonly Pick<YtAlbum, "title" | "tracks">[],
): AlbumListing => {
  const editions = pages.filter(
    ({ title }) => isLive(song) || !isLive({ title: "", album: title }),
  );
  if (editions.length === 0) return "missing";
  return editions.some(({ tracks }) =>
    tracks.some(({ title }) => isTitled(song, title) || isSpokenAlike(song, title)),
  )
    ? "with"
    : "without";
};

/**
 * Where [song] goes, or null when nothing says so surely:
 *
 * - on an album of its album's name written another way, its number there;
 * - a song [alone] on an album that is its own title is a single's: its first track, unless a
 *   release of that name says another, dated from the song's first release, whatever this copy is;
 * - the release of the file's [own] video;
 * - for an album that doesn't have the song ([listing]), a release with the same recording, the
 *   artist's own albums before compilations, then the earliest; when the album only repeats the
 *   artist, failing that, the artist's first release of the song.
 */
export const songReleasePlace = (
  song: SongLookup,
  {
    own,
    releases,
    listing,
    alone,
    known,
  }: {
    readonly own: SongRelease | null;
    readonly releases: readonly SongRelease[];
    readonly listing: AlbumListing;
    /** Whether no other song in the Library is on an album of that name. */
    readonly alone: boolean;
    /** The track number the song has already; null without one. */
    readonly known: number | null;
  },
): SongReleasePlace | null => {
  const found = releases.filter((release) => isSong(song, release));
  const versions = found.filter((release) => isSameVersion(song, release));
  const named = found.filter(
    (release) => release.trackNumber !== null && isAlikeAlbum(song, release.album),
  );
  if (isNamedAsSong(song) && alone && listing !== null) {
    const single = first(
      named.filter(
        (release) =>
          isSameVersion(song, release) && (known === null || release.trackNumber === known),
      ),
      (release) => yearOf(release) * ANY_LENGTH_MS + lengthGap(song, release),
    );
    // Its number is already another release's, which nothing found is.
    if (single === undefined && known !== null && known !== 1) return null;
    // Further down its release it is an album's title track, dated with it.
    if (single !== undefined && single.trackNumber !== 1)
      return {
        ...placeOf(single),
        year: isSameEdition(single.album, song.album ?? "") ? single.year : null,
      };
    return {
      trackNumber: 1,
      discNumber: null,
      year: originalYear(versions) ?? own?.year ?? null,
    };
  }

  const isOwnEdition = (release: SongRelease) =>
    isSameEdition(release.album, song.album ?? "") && isSameVersion(song, release);
  // The live album's recording, whose tag just doesn't say live.
  const isLiveCut = (release: SongRelease) =>
    !isLive(song) &&
    isLive(release) &&
    isAlikeAlbum(song, release.album) &&
    lengthGap(song, release) <= UNSAID_LIVE_MS;
  const gapOf = (cuts: readonly SongRelease[]) =>
    Math.min(...cuts.map((release) => lengthGap(song, release)));
  const studioGap = gapOf(versions);
  const isLiveNearer = own === null && gapOf(found.filter(isLiveCut)) < studioGap;
  // A studio cut that may be its album's too: either is the file's.
  if (isLiveNearer && studioGap <= SAME_ALBUM_CUT_MS) return null;
  const alike =
    own !== null && own.trackNumber !== null && isAlikeAlbum(song, own.album)
      ? own
      : first(
          [...named, ...releases.filter((release) => isRespelled(song, release))].filter(
            (release) =>
              release.trackNumber !== null &&
              (isLive(song) === isLive(release) || (isLiveNearer && isLiveCut(release))) &&
              lengthGap(song, release) <=
                (isSameVersion(song, release) ? SAME_ALBUM_CUT_MS : SAME_RECORDING_MS),
          ),
          (release) => lengthGap(song, release) + (isOwnEdition(release) ? 0 : ANY_LENGTH_MS),
        );
  if (alike !== undefined)
    return { ...placeOf(alike), year: isOwnEdition(alike) ? alike.year : null };

  if (song.album === null) return null;
  if (own !== null) return movedTo(own);
  if (isLiveNearer) return null;
  // Loose files share an album that only repeats the artist; one YouTube Music lacks is that.
  const repeated = isNamedAsArtist(song);
  if (listing !== "without" && !(listing === "missing" && (alone || repeated))) return null;
  const placed = found.filter((release) => movedTo(release) !== null);
  const isArtists = (release: SongRelease) => isSongsArtist(song, release.albumArtist);
  const recording = first(
    placed.filter((release) =>
      isSameTitleVersion(song, release)
        ? lengthGap(song, release) <= SAME_RECORDING_MS
        : versions.length === 0 &&
          isUnsaidLive(song, release) &&
          lengthGap(song, release) <= UNSAID_LIVE_MS,
    ),
    (release) => yearOf(release) + (isArtists(release) ? 0 : ANY_YEAR),
  );
  const official =
    repeated && listing === "missing"
      ? first(
          placed.filter((release) => isSameVersion(song, release) && isArtists(release)),
          yearOf,
        )
      : undefined;
  return movedTo(recording ?? official);
};
