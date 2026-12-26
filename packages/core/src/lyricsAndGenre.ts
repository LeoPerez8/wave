/**
 * Fix Song: finding what a song lacks of its lyrics (LRCLIB), genre, track
 * number, year, explicit flag and cover (Deezer) online. Which songs it's for, what is asked and
 * sent, which result is the song, what is written and how a run went.
 * Fetching and writing the tags live in the app and the native module.
 */

import { en, type Catalogue } from "./catalogueEn.ts";
import { artistPhotoName, artistPhotoQuery } from "./artistPhoto.ts";
import type { ExplicitFlag } from "./explicit.ts";
import { splitCredit } from "./credits.ts";
import type { GenreClaim } from "./genreEvidence.ts";
import { UNKNOWN_ALBUM } from "./library.ts";
import {
  isSameFullCredit,
  isSameRecording,
  recordingKeyOf,
  type RecordingMatchSide,
} from "./recordingMatch.ts";
import { isSameSpelledRecording } from "./recordingSpelling.ts";
import { musicVideoAudioTrack } from "./spotifyImport.ts";

/** What a lookup sends about a song: nothing else leaves the phone. */
export interface SongLookup {
  /** Local corroboration for a release conflict. Never included in search terms. */
  readonly year?: number | null;
  readonly trackNumber?: number | null;
  readonly discNumber?: number | null;
  readonly title: string;
  readonly artist: string;
  /** Null for a song without an album tag. */
  readonly album: string | null;
  /** 0 when unknown. */
  readonly durationMs: number;
}

const tidy = (value: string): string => value.replace(/\s+/g, " ").trim();

/**
 * What to look [song] up by, or null when it can't be told apart from other
 * songs (no title, or an "Unknown Artist" / "Various Artists" stand-in): those
 * are never looked up.
 */
export const songLookup = (song: {
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly durationMs: number;
}): SongLookup | null => {
  const title = tidy(song.title);
  const artist = artistPhotoQuery(song.artist);
  if (title === "" || artist === null) return null;
  const album = tidy(song.album);
  return {
    title,
    artist,
    album: album === "" || album === UNKNOWN_ALBUM ? null : album,
    durationMs: song.durationMs,
  };
};

/** A featured-artist credit and everything after it: "Song (feat. X)", "Artist ft. X". */
const FEATURING = /\s*[([]?\s*\b(?:feat|ft|featuring)\b\.?\s.*$/i;
/** A version note after a dash: "Song - Remastered 2011", "Song - Live". */
const VERSION_NOTE =
  /\s+[-–—]\s+.*\b(?:remaster(?:ed)?|live|mono|stereo|version|edit|mix|remix|demo|acoustic|bonus|single|radio|explicit|deluxe|\d{4})\b.*$/i;
/** A note in brackets: "Song (Live)", "Song [Remastered]". */
const BRACKETED = /\s*(?:\([^)]*\)|\[[^\]]*\])/g;

/**
 * A song title as matching compares it: what `artistPhotoName` ignores, plus
 * featured artists and version notes ("(Live)", "- Remastered 2011"), which
 * the length check tells apart instead.
 */
export const titleName = (title: string): string => {
  const bare = title.replace(FEATURING, "").replace(VERSION_NOTE, "").replace(BRACKETED, "");
  return artistPhotoName(artistPhotoName(bare) === "" ? title : bare);
};

/** An artist as matching compares it: `artistPhotoName`, without featured artists. */
const artistName = (artist: string): string => {
  const bare = artist.replace(FEATURING, "");
  return artistPhotoName(artistPhotoName(bare) === "" ? artist : bare);
};

// Remove upload labels and credits for discovery only. Keep named mixes and edition notes.
const healthTitle = (song: SongLookup): string => {
  const title = song.title
    .replace(
      /\s*[([]\s*(?:(?:official|oficial)\s+)?(?:music video|v[i\u00ed]deo|[\u00e1a]udio|lyrics?|visualizer|clipe|videoclipe)(?:\s+(?:oficial|official))?\s*[)\]]/giu,
      "",
    )
    .replace(/\s*[([]\s*(?:feat\.?|ft\.?|featuring|part\.)\s+[^)\]]+[)\]]/giu, "")
    .trim();
  const [artist, rest, extra] = title.split(/\s+[-–—]\s+/u);
  if (artist && rest && !extra && isSameFullCredit(artist, song.artist)) return rest;
  return title || song.title;
};

/** Shorter terms for a second search. Never use them as the reference for a match. */
export const healthSearch = (song: SongLookup): SongLookup => {
  const artist = song.artist.replace(/\s+-\s+topic$/iu, "");
  return {
    ...song,
    title: healthTitle(song),
    artist: artistPhotoQuery(splitCredit(artist)[0] ?? artist) ?? song.artist,
  };
};

/**
 * What Library Health asks LRCLIB when the first search finds nothing: the title without its notes
 * and the first artist, as free text, since each entry credits guests and writes notes its own way.
 */
export const healthLyricsSearchUrl = (song: SongLookup): string => {
  const query = healthSearch(song);
  return lrclibSearchUrl(
    { ...query, title: tidy(query.title.replace(BRACKETED, "")) || query.title },
    true,
  );
};

/** Broader results must account for the entire credit, including guests in the title. */
export const healthRecording = (song: SongLookup, candidate: SongLookup): boolean => {
  const original = { ...song, credit: song.artist };
  const result = { ...candidate, credit: candidate.artist };
  const key = recordingKeyOf(original, true);
  return (
    key !== null &&
    key === recordingKeyOf(result, true) &&
    isSameRecording(original, result) &&
    artistPhotoName(healthTitle(song)) === artistPhotoName(healthTitle(candidate))
  );
};

/** [artist] without the stylized spelling some catalogues credit. */
export const genreCredit = (artist: string) =>
  artist
    .replace(/\s+-\s+topic$/iu, "")
    .trim()
    .replace(/^ko\u042fn$/iu, "Korn")
    .replace(/^BTS \(\ubc29\ud0c4\uc18c\ub144\ub2e8\)$/iu, "BTS")
    .replace(/^Wanna\s?One(?: \(\uc6cc\ub108\uc6d0\))?$/iu, "Wanna One");

/** The first artist [credit] names, as matching compares it ("Clipse, Pusha T & Malice" is "clipse"). */
const primaryArtistName = (credit: string): string => artistName(splitCredit(credit)[0] ?? credit);

/** Whether a result's title and artist are [song]'s. */
export const isSameSong = (song: SongLookup, title: string, artist: string): boolean =>
  titleName(title) === titleName(song.title) && artistName(artist) === artistName(song.artist);

/** How close a primary-artist match's length must be: as close as lyrics must be. */
const PRIMARY_ARTIST_LENGTH_MS = 2000;

/**
 * Whether a result is [song] by its title and primary artist alone, since
 * services credit a song by several artists differently ("Clipse, Pusha T &
 * Malice" on the file, "Clipse" on Deezer). A credit split without the
 * Library's known names cuts some band names apart ("Simon & Garfunkel" is
 * "Simon"), so the lengths must be known and agree too.
 */
const isSameSongByPrimaryArtist = (
  song: SongLookup,
  title: string,
  artist: string,
  durationMs: number,
): boolean =>
  titleName(title) === titleName(song.title) &&
  primaryArtistName(artist) === primaryArtistName(song.artist) &&
  song.durationMs > 0 &&
  durationMs > 0 &&
  Math.abs(song.durationMs - durationMs) <= PRIMARY_ARTIST_LENGTH_MS;

/** An album's name as matching compares it: `titleName`, and a name of only symbols ("÷") as it is. */
const albumName = (album: string): string => {
  const bare = album
    .replace(BRACKETED, "")
    .replace(/\s+-\s+single$/iu, "")
    .trim();
  return bare !== "" && artistPhotoName(bare) === "" ? bare : titleName(bare === "" ? album : bare);
};

/** Whether two album names are one album's, whichever edition ("(Deluxe)", " - Single"). */
export const isSameAlbumName = (a: string, b: string): boolean => albumName(a) === albumName(b);

/** Words of a note that names another edition of an album, with its own songs, numbers or year. */
const EDITION =
  /\b(?:deluxe|edition|edi[cç][aã]o|remaster\w*|expanded|extended|anniversary|bonus|version|vers[aã]o|live|ao vivo|remix\w*)\b/giu;

/** Whether two names of one album are of the same edition: "X (Deluxe)" isn't "X". */
export const isSameEdition = (a: string, b: string): boolean => {
  const notes = (name: string) =>
    (name.match(BRACKETED) ?? [])
      .flatMap((note) => note.toLowerCase().match(EDITION) ?? [])
      .sort()
      .join(" ");
  return notes(a) === notes(b);
};

/** Whether a result is from [song]'s album. */
const isSameAlbum = (song: SongLookup, album: string | null): boolean =>
  song.album !== null && album !== null && isSameAlbumName(album, song.album);

/** How far a result's length is from [song]'s; 0 when either is unknown. */
const lengthGap = (song: SongLookup, durationMs: number): number =>
  song.durationMs > 0 && durationMs > 0 ? Math.abs(song.durationMs - durationMs) : 0;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value : null;

/** Lyrics found for a song: LRC when [synced], plain text otherwise. */
export interface FoundLyrics {
  readonly synced: boolean;
  readonly text: string;
}

/** A song an LRCLIB search found. */
export interface LyricsCandidate {
  readonly title: string;
  readonly artist: string;
  readonly album: string | null;
  /** 0 when unknown. */
  readonly durationMs: number;
  readonly instrumental: boolean;
  readonly plain: string | null;
  /** LRC. */
  readonly synced: string | null;
}

/** How LRCLIB asks clients to name themselves. */
export const LRCLIB_HEADERS = {
  "User-Agent": "Wave (https://github.com/LeoPerez8/wave)",
} as const;

/** LRCLIB's search (free, no key) for [song]: by title and artist; the album and length pick among results. */
export const lrclibSearchUrl = (song: SongLookup, freeText = false): string =>
  freeText
    ? `https://lrclib.net/api/search?q=${encodeURIComponent(`${song.title} ${song.artist}`)}`
    : `https://lrclib.net/api/search?track_name=${encodeURIComponent(song.title)}&artist_name=${encodeURIComponent(song.artist)}`;

/**
 * The songs in an LRCLIB search response, in its order; null when the response
 * isn't a search result (an error, a rate limit): a failed lookup.
 */
export const lrclibCandidates = (response: unknown): LyricsCandidate[] | null => {
  if (!Array.isArray(response)) return null;
  return response.flatMap((song: unknown) => {
    if (!isRecord(song) || typeof song.trackName !== "string") return [];
    if (typeof song.artistName !== "string") return [];
    return [
      {
        title: song.trackName,
        artist: song.artistName,
        album: text(song.albumName),
        durationMs: typeof song.duration === "number" ? Math.round(song.duration * 1000) : 0,
        instrumental: song.instrumental === true,
        plain: text(song.plainLyrics),
        synced: text(song.syncedLyrics),
      },
    ];
  });
};

/** How far apart (ms) a result's length may be from the song's: LRCLIB's own tolerance. */
const LYRICS_LENGTH_TOLERANCE_MS = 2000;

/**
 * [song]'s lyrics among [candidates], or null without a confident match. Only
 * results with the song's title and artist (see `titleName`) and, when both
 * lengths are known, within 2 seconds of its length count. Synced lyrics win
 * over plain ones; then a result from the song's album; then the closest length.
 */
export const pickFoundLyrics = (
  song: SongLookup,
  candidates: readonly LyricsCandidate[],
): FoundLyrics | null => pickLyrics(song, candidates, sameSong);

const sameSong = (song: SongLookup, candidate: SongLookup): boolean =>
  isSameSong(song, candidate.title, candidate.artist);

/**
 * The same recording with its guests credited differently, or its names in another script. Only
 * for lyrics, which such a copy shares at the same length, and on an album already known to be the
 * song's: the other tags come from a strict match.
 */
const sameWords = (song: SongLookup, candidate: SongLookup): boolean => {
  const original = { ...song, credit: song.artist };
  const result = { ...candidate, credit: candidate.artist };
  return isSameRecording(original, result) || isSameSpelledRecording(original, result);
};

/** What Library Health's broader LRCLIB search found, the closest credit first. */
export const pickHealthLyrics = (
  song: SongLookup,
  candidates: readonly LyricsCandidate[],
): FoundLyrics | null =>
  pickLyrics(song, candidates, healthRecording) ?? pickLyrics(song, candidates, sameWords);

/** Whether LRCLIB says [song] is an instrumental: a copy of it, at its length, marked as one. */
export const isInstrumental = (song: SongLookup, candidates: readonly LyricsCandidate[]): boolean =>
  candidates.some(
    (candidate) =>
      candidate.instrumental &&
      candidate.durationMs > 0 &&
      lengthGap(song, candidate.durationMs) <= LYRICS_LENGTH_TOLERANCE_MS &&
      sameWords(song, candidate),
  );

const pickLyrics = (
  song: SongLookup,
  candidates: readonly LyricsCandidate[],
  same: (song: SongLookup, candidate: SongLookup) => boolean,
): FoundLyrics | null => {
  let best: { found: FoundLyrics; rank: readonly number[] } | null = null;
  for (const candidate of candidates) {
    if (candidate.instrumental) continue;
    if (!same(song, candidate)) continue;
    const gap = lengthGap(song, candidate.durationMs);
    if (gap > LYRICS_LENGTH_TOLERANCE_MS) continue;
    const synced = text(candidate.synced);
    const plain = text(candidate.plain);
    const found =
      synced !== null
        ? { synced: true, text: synced }
        : plain !== null
          ? { synced: false, text: plain }
          : null;
    if (found === null) continue;
    const rank = [found.synced ? 0 : 1, isSameAlbum(song, candidate.album) ? 0 : 1, gap];
    if (best === null || isBetter(rank, best.rank)) best = { found, rank };
  }
  return best?.found ?? null;
};

/** A track a Deezer search found, with the album it is on. */
export interface GenreCandidate {
  readonly trackId: number;
  readonly title: string;
  readonly artist: string;
  /** Deezer's id for that artist; absent when the response gives none. */
  readonly artistId?: number;
  readonly album: string;
  readonly albumId: number;
  /** 0 when unknown. */
  readonly durationMs: number;
  /** Deezer's `explicit_lyrics`; unknown when the response doesn't say. */
  readonly explicit: ExplicitFlag;
  /** Its album's cover (Deezer's 1000 px `cover_xl`, else `cover_big`), when the response gives one. */
  readonly coverUrl?: string;
}

/** A Deezer album's cover from a search result's album: its largest, when there is one. */
const albumCover = (album: Record<string, unknown>): string | null =>
  text(album.cover_xl) ?? text(album.cover_big);

/**
 * Deezer's open track search (no account or key) for [song], by artist and
 * title; its album's genre is the song's. (Deezer's `artist:"…"` filters
 * return nothing for many songs, so this is a plain query.)
 */
export const deezerTrackSearchUrl = (song: SongLookup, titleFirst = false): string =>
  titleFirst
    ? `https://api.deezer.com/search/track?q=${encodeURIComponent(`${song.title} ${song.artist}`)}&limit=25`
    : `https://api.deezer.com/search/track?q=${encodeURIComponent(`${song.artist} ${song.title}`)}&limit=25`;

const deezerExplicit = (track: Record<string, unknown>): ExplicitFlag =>
  typeof track.explicit_lyrics !== "boolean"
    ? "unknown"
    : track.explicit_lyrics
      ? "explicit"
      : "clean";

/** The tracks in a Deezer search response, in its order; null when it isn't a search result. */
export const deezerTrackCandidates = (response: unknown): GenreCandidate[] | null => {
  if (!isRecord(response) || !Array.isArray(response.data)) return null;
  return response.data.flatMap((track: unknown) => {
    if (!isRecord(track) || typeof track.id !== "number" || typeof track.title !== "string")
      return [];
    const { artist, album } = track;
    if (!isRecord(artist) || typeof artist.name !== "string") return [];
    if (!isRecord(album) || typeof album.id !== "number" || typeof album.title !== "string")
      return [];
    const coverUrl = albumCover(album);
    return [
      {
        trackId: track.id,
        title: track.title,
        artist: artist.name,
        ...(typeof artist.id === "number" ? { artistId: artist.id } : {}),
        album: album.title,
        albumId: album.id,
        durationMs: typeof track.duration === "number" ? track.duration * 1000 : 0,
        explicit: deezerExplicit(track),
        ...(coverUrl === null ? {} : { coverUrl }),
      },
    ];
  });
};

/** The Deezer track that is a song, and whether it's on the song's own album. */
export interface DeezerMatch {
  readonly trackId: number;
  readonly albumId: number;
  /**
   * Whether Deezer's album is the song's (titles compared as matching does):
   * only then do its year and the track's place on it describe the song's file.
   */
  readonly onSongsAlbum: boolean;
  /**
   * Whether Deezer marks the track explicit (its `explicit_lyrics`), whichever
   * album it's on: the search's answer, so the flag costs no request.
   */
  readonly explicit: ExplicitFlag;
  /** Its album's cover, when the search gave one: the song's only on its own album. */
  readonly coverUrl?: string;
  /**
   * The album's title, for a music video downloaded as a song (`pickDeezerVideoAlbum`): the
   * album it gives the song, which has none.
   */
  readonly album?: string;
}

/**
 * The Deezer track that is [song], or null without a confident match: a track
 * with the song's title and artist (or its primary artist, at the song's
 * length: `isSameSongByPrimaryArtist`), preferring one on the song's own
 * album, then the whole credit, then the closest length. Its album's genre
 * is the song's. Covers and the DJ's ISRC lookup match this way; genre lookups match the
 * recording strictly (`pickDeezerRecording`).
 */
export const pickDeezerTrack = (
  song: SongLookup,
  candidates: readonly GenreCandidate[],
): DeezerMatch | null =>
  bestDeezerMatch(song, candidates, (candidate) => {
    const sameCredit = isSameSong(song, candidate.title, candidate.artist);
    return sameCredit ||
      isSameSongByPrimaryArtist(song, candidate.title, candidate.artist, candidate.durationMs)
      ? sameCredit
      : null;
  });

/**
 * The Deezer track that is [song]'s recording, for its genre and tags (download, Fix Song,
 * streamed songs), or null without a confident match: a track that is the same recording by
 * Core's matcher (`isSameRecording`: the title, a credited artist in any order or
 * alias, lengths within 3 s and the same version markers), preferring one on the song's own
 * album, then the whole credit, then the closest length. Its album's genres are the song's.
 */
export const pickDeezerRecording = (
  song: SongLookup,
  candidates: readonly GenreCandidate[],
): DeezerMatch | null => pickRecording(song, candidates, isSameRecording);

/**
 * `pickDeezerRecording`, or without a match the track that is [song] in another script or spelling
 * (`isSameSpelledRecording`). Only for reading a genre: a song's year, place and cover come from a
 * strict match.
 */
export const pickDeezerGenreRecording = (
  song: SongLookup,
  candidates: readonly GenreCandidate[],
): DeezerMatch | null =>
  pickDeezerRecording(song, candidates) ?? pickRecording(song, candidates, isSameSpelledRecording);

const pickRecording = (
  song: SongLookup,
  candidates: readonly GenreCandidate[],
  same: (song: RecordingMatchSide, candidate: RecordingMatchSide) => boolean,
): DeezerMatch | null => {
  const seen = { ...song, credit: song.artist };
  return bestDeezerMatch(song, candidates, (candidate) =>
    same(seen, { ...candidate, credit: candidate.artist })
      ? isSameFullCredit(song.artist, candidate.artist)
      : null,
  );
};

/**
 * Of [candidates] that [sameCredit] accepts (null for one that isn't [song]), the best match:
 * one on the song's own album, then one with the whole credit, then the closest length.
 */
const bestDeezerMatch = (
  song: SongLookup,
  candidates: readonly GenreCandidate[],
  sameCredit: (candidate: GenreCandidate) => boolean | null,
): DeezerMatch | null => {
  let best: { match: DeezerMatch; rank: readonly number[] } | null = null;
  for (const candidate of candidates) {
    const credit = sameCredit(candidate);
    if (credit === null) continue;
    const onSongsAlbum = isSameAlbum(song, candidate.album);
    const rank = [onSongsAlbum ? 0 : 1, credit ? 0 : 1, lengthGap(song, candidate.durationMs)];
    if (best === null || isBetter(rank, best.rank)) {
      const { trackId, albumId, explicit, coverUrl } = candidate;
      const cover = coverUrl === undefined ? {} : { coverUrl };
      best = { match: { trackId, albumId, onSongsAlbum, explicit, ...cover }, rank };
    }
  }
  return best?.match ?? null;
};

/**
 * The Deezer track a music video downloaded as a song ([video], with no album) is the video of,
 * or null without a confident match: its recording by the rules a music video's audio track is
 * found by (Core's `musicVideoAudioTrack`: the video's music video note set aside, the same
 * edition notes, the video up to 3 seconds shorter or 60 seconds longer than the track, which
 * may play up to a second longer than Deezer's whole seconds say, credits split as the Library
 * splits them). Of the matches, an album named otherwise than the song comes before a
 * single named after it, then Deezer's order. Its album becomes the song's (`onSongsAlbum`), so
 * its year, its place on it and its cover are the song's too.
 */
const DEEZER_SECOND_MS = 999;

export const pickDeezerVideoAlbum = (
  video: SongLookup,
  candidates: readonly GenreCandidate[],
): DeezerMatch | null => {
  const seen = {
    title: video.title,
    artists: splitCredit(video.artist),
    durationMs: video.durationMs > 0 ? video.durationMs : null,
    album: null,
  };
  const matches = candidates.filter(
    (candidate) =>
      musicVideoAudioTrack(seen, [
        {
          title: candidate.title,
          artists: splitCredit(candidate.artist),
          // Deezer gives whole seconds: the track may play up to a second longer than it says.
          durationMs: candidate.durationMs > 0 ? candidate.durationMs + DEEZER_SECOND_MS : null,
          album: candidate.album,
        },
      ]) !== null,
  );
  const best =
    matches.find((candidate) => titleName(candidate.album) !== titleName(candidate.title)) ??
    matches[0];
  if (best === undefined) return null;
  const { trackId, albumId, album, explicit, coverUrl } = best;
  return {
    trackId,
    albumId,
    album,
    onSongsAlbum: true,
    explicit,
    ...(coverUrl === undefined ? {} : { coverUrl }),
  };
};

/** A Deezer album, which lists its genres. */
export const deezerAlbumUrl = (albumId: number): string =>
  `https://api.deezer.com/album/${albumId}`;

/** A Deezer artist's most played songs, at most [limit]. */
export const deezerArtistTopUrl = (artistId: number, limit: number): string =>
  `https://api.deezer.com/artist/${artistId}/top?limit=${limit}`;

/** What Wave takes from a Deezer album: its genres and the year it came out. */
export interface DeezerAlbum {
  /** Every genre it lists, in Deezer's order. */
  readonly genres: readonly string[];
  readonly year: number | null;
}

/** The year of a Deezer `release_date` ("1997-05-21"); null when missing or malformed ("0000-00-00"). */
const releaseYear = (value: unknown): number | null => {
  const match = typeof value === "string" ? /^(\d{4})(?:-\d{2}-\d{2})?$/.exec(value.trim()) : null;
  const year = match === null ? 0 : Number(match[1]);
  return year > 0 ? year : null;
};

/**
 * The genres (none when it lists none) and year (null when it doesn't give it) of a Deezer album
 * response; null when the response isn't an album (a failed lookup).
 */
export const deezerAlbum = (response: unknown): DeezerAlbum | null => {
  if (!isRecord(response) || typeof response.id !== "number") return null;
  const listed = isRecord(response.genres) ? response.genres.data : undefined;
  const names = (Array.isArray(listed) ? listed : []).flatMap((genre: unknown) => {
    const name = isRecord(genre) ? text(genre.name)?.trim() : undefined;
    return name === undefined ? [] : [name];
  });
  const genres = [...new Set(names)];
  return { genres, year: releaseYear(response.release_date) };
};

/**
 * The origin of a store's genre that came with the distributor's delivery: Deezer's album genres
 * and Apple's track genre. Copies of one origin count once, so the two are never two votes.
 */
export const DISTRIBUTOR_GENRE_ORIGIN = "deezer-album";

/**
 * Deezer's claim about a recording's genres: every genre of the album it matched ([albumId]),
 * about that album edition, not the recording. Null for an album without genres.
 */
export const deezerAlbumGenreClaim = (
  albumId: number,
  album: Pick<DeezerAlbum, "genres">,
  version: string,
): GenreClaim | null =>
  album.genres.length === 0
    ? null
    : {
        source: "deezer",
        origin: DISTRIBUTOR_GENRE_ORIGIN,
        version,
        rights: "Deezer API Terms of Use, read on the listener's own device.",
        scope: "albumEdition",
        edition: `deezer:${albumId}`,
        genres: album.genres,
      };

/**
 * A Deezer album's tracklist, which says where each track sits on it. One
 * page holds any real album (Deezer's default page is 25 tracks).
 */
export const deezerAlbumTracksUrl = (albumId: number): string =>
  `https://api.deezer.com/album/${albumId}/tracks?limit=500`;

/** Deezer's open album search for the album [song] is tagged with. */
export const deezerAlbumSearchUrl = (song: SongLookup): string =>
  `https://api.deezer.com/search/album?q=${encodeURIComponent(`${healthSearch(song).artist} ${song.album ?? ""}`)}&limit=15`;

/** An album a Deezer search found. */
export interface DeezerAlbumCandidate {
  readonly albumId: number;
  readonly album: string;
  readonly coverUrl?: string;
  /** Whether it has the very name the song's album tag has, not another edition's. */
  readonly exact: boolean;
}

/** How many of a search's releases under one album's name are read for a song. */
const ALBUM_EDITIONS = 3;

/**
 * The albums in a Deezer album search [response] that are [song]'s, its exact edition first; null
 * when it isn't a search result (a failed lookup).
 */
export const songsDeezerAlbums = (
  song: SongLookup,
  response: unknown,
): DeezerAlbumCandidate[] | null => {
  if (!isRecord(response) || !Array.isArray(response.data)) return null;
  const isExact = (album: string) => artistPhotoName(album) === artistPhotoName(song.album ?? "");
  return response.data
    .flatMap((album: unknown): DeezerAlbumCandidate[] => {
      if (!isRecord(album) || typeof album.id !== "number" || typeof album.title !== "string")
        return [];
      if (!isSameAlbum(song, album.title)) return [];
      const coverUrl = albumCover(album);
      return [
        {
          albumId: album.id,
          album: album.title,
          exact: isExact(album.title),
          ...(coverUrl === null ? {} : { coverUrl }),
        },
      ];
    })
    .sort((a, b) => Number(b.exact) - Number(a.exact))
    .slice(0, ALBUM_EDITIONS);
};

/** How far a song's length may be from its album's track: a music video's audio runs longer. */
const ALBUM_TRACK_LENGTH_MS = 60_000;

/** Notes of an album's short pieces, which share a song's title without being it. */
const ALBUM_PART = /\b(?:reprise|interlude|commentary|intro|outro|skit)\b/iu;

/**
 * The one of an album's [cuts] that is [song], and whether it is as long ([close]); null when none
 * is, or when two are and the length can't tell them apart.
 */
export const pickAlbumCut = <
  C extends { readonly title: string; readonly artist: string; readonly durationMs: number },
>(
  song: SongLookup,
  album: string,
  cuts: readonly C[],
): (C & { readonly close: boolean }) | null => {
  const same = cuts.flatMap((cut) => {
    const gap = lengthGap(song, cut.durationMs);
    return cut.durationMs > 0 &&
      gap <= ALBUM_TRACK_LENGTH_MS &&
      ALBUM_PART.test(cut.title) === ALBUM_PART.test(song.title) &&
      sameWords(song, { ...cut, album, durationMs: song.durationMs })
      ? [{ ...cut, close: gap <= PRIMARY_ARTIST_LENGTH_MS }]
      : [];
  });
  const close = same.filter((cut) => cut.close);
  const [best, other] = close.length > 0 ? close : same;
  return best === undefined || other !== undefined ? null : best;
};

/**
 * The track of [album] that is [song], from its [tracklist], or null. The album is already
 * the song's, so the title, an artist and the version decide, and the length only between tracks
 * that share them: the audio of a music video isn't its album cut's length. Two such tracks that
 * the length can't tell apart give none.
 */
export const pickDeezerAlbumTrack = (
  song: SongLookup,
  { albumId, album, coverUrl }: DeezerAlbumCandidate,
  tracklist: readonly DeezerAlbumTrack[],
): DeezerMatch | null => {
  const best = pickAlbumCut(
    song,
    album,
    tracklist.flatMap(({ trackId, cut }) => (cut === undefined ? [] : [{ trackId, ...cut }])),
  );
  if (best === null) return null;
  return {
    trackId: best.trackId,
    albumId,
    onSongsAlbum: true,
    // Another cut's flag says nothing about this file.
    explicit: best.close ? best.explicit : "unknown",
    ...(coverUrl === undefined ? {} : { coverUrl }),
  };
};

/** Where a track sits on a Deezer album. */
export interface DeezerAlbumTrack {
  readonly trackId: number;
  readonly trackNumber: number;
  /** Null when Deezer doesn't give one. */
  readonly discNumber: number | null;
  /** What the track is, to find a song by; absent when Deezer doesn't name it. */
  readonly cut?: {
    readonly title: string;
    readonly artist: string;
    readonly durationMs: number;
    readonly explicit: ExplicitFlag;
  };
}

const positive = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;

/**
 * The tracks of a Deezer album tracklist response with their place on it
 * (tracks without a number are left out); null when the response isn't a
 * tracklist (a failed lookup).
 */
export const deezerAlbumTracks = (response: unknown): DeezerAlbumTrack[] | null => {
  if (!isRecord(response) || !Array.isArray(response.data)) return null;
  return response.data.flatMap((track: unknown) => {
    if (!isRecord(track) || typeof track.id !== "number") return [];
    const trackNumber = positive(track.track_position);
    if (trackNumber === null) return [];
    const { id, title, artist, duration } = track;
    const named = typeof title === "string" && isRecord(artist) && typeof artist.name === "string";
    return [
      {
        trackId: id,
        trackNumber,
        discNumber: positive(track.disk_number),
        ...(named
          ? {
              cut: {
                title,
                artist: artist.name as string,
                durationMs: typeof duration === "number" ? duration * 1000 : 0,
                explicit: deezerExplicit(track),
              },
            }
          : {}),
      },
    ];
  });
};

/**
 * What Deezer says about a song: its album's year, and where it
 * sits on that album (the disc only for an album on more than one disc). Each
 * is null when unknown. And whether it's explicit, from the matched track
 * (unknown when Deezer doesn't say), and its album's cover (absent when not
 * found).
 */
export interface DeezerTags {
  readonly trackNumber: number | null;
  readonly discNumber: number | null;
  readonly year: number | null;
  readonly explicit: ExplicitFlag;
  /** The address of the cover of the song's own album, from the search; absent when there's none. */
  readonly coverUrl?: string;
  /**
   * The year of the edition the song was found on by its album's name, which may be a reissue's:
   * the song's only when `uncontestedAlbumYear` says so. Absent when not looked up.
   */
  readonly editionYear?: number;
  /** The album a music video downloaded as a song goes on (`pickDeezerVideoAlbum`); absent otherwise. */
  readonly album?: string;
}

/**
 * What Deezer says about the song [match] is, from its [album] (null when not
 * fetched: the song has its year) and that album's [tracklist]
 * (null when not fetched: the song has a number). The explicit flag is always the track's; the year and the track's place
 * only when the album is the song's own (`DeezerMatch.onSongsAlbum`), since
 * another album (a compilation, a live record) numbers and dates it
 * differently, and its cover isn't the song's either.
 */
export const deezerTags = (
  match: DeezerMatch,
  album: DeezerAlbum | null,
  tracklist: readonly DeezerAlbumTrack[] | null,
): DeezerTags => {
  const { explicit } = match;
  if (!match.onSongsAlbum) return { trackNumber: null, discNumber: null, year: null, explicit };
  const place = tracklist?.find((track) => track.trackId === match.trackId);
  const discs = tracklist?.some((track) => (track.discNumber ?? 1) > 1) ?? false;
  return {
    trackNumber: place?.trackNumber ?? null,
    discNumber: discs ? (place?.discNumber ?? null) : null,
    year: album?.year ?? null,
    explicit,
    ...(match.coverUrl === undefined ? {} : { coverUrl: match.coverUrl }),
    ...(match.album === undefined ? {} : { album: match.album }),
  };
};

/**
 * What a lookup found for a song: its lyrics (LRCLIB), what Deezer says
 * (`DeezerTags`) and the genre Wave's sources confirm. Any of them may be missing.
 */
export interface FoundTags extends DeezerTags {
  readonly lyrics: FoundLyrics | null;
  readonly genre: string | null;
  /**
   * Whether Deezer was asked and answered (whatever it matched): a music video downloaded as a
   * song it answered without an album is one it doesn't have (`videoAlbumNotFound`).
   */
  readonly deezerAnswered?: boolean;
  /**
   * Whether [coverUrl] replaces the cover the file has: a music video's thumbnail, never one the
   * owner chose (`missingTags`).
   */
  readonly replaceCover?: boolean;
  /**
   * With an [album]: the song moves there, its artist, number and year replacing the file's, since
   * its album isn't a release that has it (`songReleasePlace`).
   */
  readonly albumArtist?: string;
}

const NOTHING_FROM_DEEZER: DeezerTags = {
  trackNumber: null,
  discNumber: null,
  year: null,
  explicit: "unknown",
};

/** Where a found tag went: the file's tags, nowhere for a format without tag writing, or none to write. */
export type TagDestination = "tags" | "notWritten" | "none";

/**
 * Where the native writer put what was found: lyrics in the file's tags or,
 * for a format it can't write tags to, a sidecar `.lrc`; the genre, track
 * number (with the disc), year and explicit flag (the advisory tag) in the
 * tags or, for such a format, nowhere (`notWritten`). `none`: nothing to
 * write, or (track number, year, explicit flag) the file already has one and
 * keeps it.
 */
export interface TagWriteReport {
  readonly lyrics: "tags" | "sidecar" | "none";
  readonly genre: TagDestination;
  readonly trackNumber: TagDestination;
  readonly year: TagDestination;
  readonly explicit: TagDestination;
  /** The cover embedded in the file; absent when there was none to write. */
  readonly cover?: TagDestination;
  /** The album tag (a music video downloaded as a song's); absent when there was none to write. */
  readonly album?: TagDestination;
}

/** The services Fix Song asks: LRCLIB for lyrics, Deezer for the rest. */
export type FixSongsService = "LRCLIB" | "Deezer";

/** How fixing a song went. */
export type SongTagOutcome =
  | {
      readonly kind: "updated";
      readonly written: TagWriteReport;
      /** LRCLIB says the song has no words to find (`isInstrumental`). */
      readonly instrumental?: true;
    }
  /** Nothing found: the file is left as it was. */
  | { readonly kind: "notFound"; readonly instrumental?: true }
  /**
   * LRCLIB or Deezer couldn't be reached (`lookup`), the file couldn't be
   * written (`write`), or no lyrics were found and the format can't take the
   * genre found (`format`). The file is left as it was.
   */
  | {
      readonly kind: "failed";
      readonly reason: "lookup" | "write" | "format";
      /** For `lookup`: the services asked, none of which answered. */
      readonly services?: readonly FixSongsService[];
      /** For `write`: the phone is too full to write any song safely. */
      readonly noRoom?: true;
    };

/** How one service's lookup went: what it answered (null: nothing matched), or it couldn't be reached. */
export type TagLookup<A> = { readonly ok: true; readonly value: A } | { readonly ok: false };

/**
 * What a song's lookups found, each settled on its own: a service that
 * couldn't be reached found nothing, and what the other found is kept. A
 * service Fix Song didn't ask (null: nothing it could say was missing) found
 * nothing too. [genre] is the decision for a song without one (`confirmedTrackGenre`; null: not
 * asked). Null (a failed lookup, which counts towards `lookupsUnreachable`) only when no service
 * asked answered and no genre was confirmed. The genre's own failure counts only when nothing
 * else was asked, and its finding none never makes up for the services: it may come from answers
 * kept earlier.
 */
export const settledTags = (
  lyrics: TagLookup<FoundLyrics | null> | null,
  deezer: TagLookup<DeezerTags | null> | null,
  genre: TagLookup<string | null> | null = null,
): FoundTags | null => {
  const confirmed = genre?.ok === true ? genre.value : null;
  const asked = lyrics === null && deezer === null ? [genre] : [lyrics, deezer];
  const failed = asked.some((lookup) => lookup !== null) && !asked.some((lookup) => lookup?.ok);
  if (confirmed === null && failed) return null;
  return {
    lyrics: lyrics?.ok === true ? lyrics.value : null,
    ...((deezer?.ok === true ? deezer.value : null) ?? NOTHING_FROM_DEEZER),
    genre: confirmed,
    deezerAnswered: deezer?.ok === true,
  };
};

/**
 * The outcome of a lookup that found [found] (what was to be written) and,
 * when anything was, wrote it as [written]. Writing anything is an update,
 * the track number, year or explicit flag alone included. A format that can't
 * take the track number, year or explicit flag isn't a failure on its own:
 * only a genre it can't take, with no lyrics for a sidecar, fails.
 */
export const songTagOutcome = (
  found: FoundTags,
  written: TagWriteReport | null,
): SongTagOutcome => {
  const foundAny =
    found.lyrics !== null ||
    found.genre !== null ||
    found.trackNumber !== null ||
    found.year !== null ||
    found.explicit !== "unknown" ||
    found.coverUrl !== undefined ||
    found.album !== undefined;
  if (!foundAny || written === null) return { kind: "notFound" };
  const wroteAny =
    written.lyrics !== "none" ||
    written.genre === "tags" ||
    written.trackNumber === "tags" ||
    written.year === "tags" ||
    written.explicit === "tags" ||
    written.cover === "tags" ||
    written.album === "tags";
  if (wroteAny) return { kind: "updated", written };
  if (written.genre === "notWritten") return { kind: "failed", reason: "format" };
  return { kind: "notFound" };
};

type FixSongsText = Catalogue["fixSongs"];

const failure = (
  copy: FixSongsText,
  reason: "lookup" | "write" | "format",
  title: string,
): { title: string; message: string } => {
  switch (reason) {
    case "lookup":
      return { title: copy.lookupFailed(title), message: copy.lookupFailedMessage };
    case "write":
      return { title: copy.updateFailed(title), message: copy.writeFailedMessage };
    case "format":
      return { title: copy.updateFailed(title), message: copy.formatFailedMessage };
  }
};

/** Lookups failing in a row at which the services count as unreachable (no connection). */
const UNREACHABLE_AFTER_FAILURES = 3;

/**
 * Whether the last outcomes (in the order they ended) mean LRCLIB and Deezer
 * can't be reached: a run stops rather than fail song by song. Files that
 * couldn't be written don't count: the services answered.
 */
export const lookupsUnreachable = (outcomes: readonly SongTagOutcome[]): boolean => {
  const last = outcomes.slice(-UNREACHABLE_AFTER_FAILURES);
  return (
    last.length === UNREACHABLE_AFTER_FAILURES &&
    last.every((outcome) => outcome.kind === "failed" && outcome.reason === "lookup")
  );
};

/**
 * The services the lookups that stopped a run ([outcomes]' last failures, `lookupsUnreachable`)
 * couldn't reach, LRCLIB first.
 */
export const unreachableServices = (outcomes: readonly SongTagOutcome[]): FixSongsService[] => {
  const failed = new Set<FixSongsService>();
  for (const outcome of outcomes.slice(-UNREACHABLE_AFTER_FAILURES))
    if (outcome.kind === "failed" && outcome.reason === "lookup")
      for (const service of outcome.services ?? []) failed.add(service);
  return (["LRCLIB", "Deezer"] as const).filter((service) => failed.has(service));
};

/** What the Library index knows about a song's lyrics and genre. */
export interface IndexedLyricsAndGenre {
  /** Lyrics in the file's tags or in a sidecar `.lrc`. */
  readonly hasLyrics: boolean;
  /** Null for a song without a genre tag. */
  readonly genre: string | null;
}

/** What the Library index knows about a song's place on its album and its year. */
export interface IndexedPlace {
  readonly discNumber?: number | null;
  /** Null for a song without a track number tag. */
  readonly trackNumber: number | null;
  /** Null for a song without a year tag. */
  readonly year: number | null;
}

/** What the Library index knows about the tags a lookup finds. */
export interface IndexedTags extends IndexedLyricsAndGenre, IndexedPlace {
  /**
   * Only on a Library Health file: the genre to offer in place of the one it has, either a Last.fm
   * label that fits the artist or the confirmed one of a song Wave tagged wrongly.
   */
  readonly genreReplacement?: string | null | undefined;
  /**
   * Its advisory tag's flag (Core's `explicitFromAdvisory`): unknown when it
   * was never checked, which Fix Song fills in from Deezer's match.
   */
  readonly explicit: ExplicitFlag;
  /**
   * Its file, when known: one in a format Wave can't write tags to (`.opus`,
   * raw `.aac`) can't take the flag, so it never lacks one. An Opus stream in
   * an `.ogg` file isn't told apart by its name and still counts as lacking it.
   */
  readonly path?: string | null;
  /**
   * Its cover's thumbnail in the index: null for a song without a cover, which
   * Fix Song fills in from Deezer; absent when the caller doesn't know.
   */
  readonly thumbPath?: string | null;
  /**
   * Whether it has no album tag (its index files it under "Unknown Album"): `video` for a music
   * video Wave downloaded as a song (it has a YouTube Music video) whose album Deezer may still
   * find (`pickDeezerVideoAlbum`), `song` for any other; absent when it has an album or the
   * caller doesn't know. Without an album, a song gets no year or track number.
   */
  readonly albumless?: "song" | "video" | null;
}

/** Extensions of the formats Wave can't write tags to (`SongTagWriter.takesTags`). */
const UNTAGGABLE = /\.(?:opus|aac)$/i;

/** Whether a track number or year is missing (0 counts as missing). */
const lacks = (value: number | null): boolean => value === null || value <= 0;

const lacksGenre = (song: IndexedLyricsAndGenre): boolean => (song.genre ?? "").trim() === "";

/**
 * Whether [song]'s explicit flag was never checked (no advisory tag) and its
 * file can take one: Fix Song would write it.
 */
const lacksFlag = (song: IndexedTags): boolean =>
  song.explicit === "unknown" && !UNTAGGABLE.test(song.path ?? "");

/** Whether [song] has no cover and its file can take one: Fix Song would embed it. */
const lacksCover = (song: IndexedTags): boolean =>
  song.thumbPath === null && !UNTAGGABLE.test(song.path ?? "");

/**
 * Whether Fix Song can do something for [song]: it lacks lyrics, a genre, a
 * track number, a year, a checked explicit flag or a cover (only when the
 * caller gives its `thumbPath`). Only such songs offer it,
 * and only they are fixed.
 */
export const canFixSong = (song: IndexedTags): boolean =>
  !!song.genreReplacement ||
  !song.hasLyrics ||
  lacksGenre(song) ||
  lacksPlace(song) ||
  lacksFlag(song) ||
  lacksCover(song) ||
  song.albumless === "video";

/**
 * Whether [song] lacks a track number or a year it can be given: a song without an album gets
 * neither (Deezer's are the song's own album's), unless Deezer may still find its album.
 */
const lacksPlace = (song: IndexedTags): boolean =>
  song.albumless !== "song" && (lacks(song.trackNumber) || lacks(song.year));

/**
 * Whether looking for [song] on its own album can still help: no track matched ([first] null), or only one on another release.
 */
export const healthAlbumRetry = (
  song: SongLookup,
  has: IndexedTags,
  first: DeezerTags | null,
): boolean =>
  !!song.album &&
  !first?.album &&
  !first?.coverUrl &&
  (first?.year ?? null) === null &&
  (first?.trackNumber ?? null) === null &&
  (lacksCover(has) || lacksPlace(has));

/** Whether [song] lacks a track number or year that its own album can give it. */
export const lacksAlbumPlace = (song: IndexedTags): boolean =>
  song.albumless == null && lacksPlace(song);

/**
 * The year of an album's other songs in the Library, [years], when they agree: an album has one.
 * Null without any, or when they differ.
 */
export const agreedAlbumYear = (years: readonly number[]): number | null => {
  const [first] = years;
  return first !== undefined && years.every((year) => year === first) ? first : null;
};

/**
 * The year of [album] when no release was found with the song on it: from Deezer's [edition] and
 * YouTube Music's [releases] of the album, which mustn't contradict each other, since either may
 * be a reissue. Deezer's counts when YouTube Music lists no other year for that edition; without
 * one, the releases of the album's own edition must share a year. Null when YouTube Music wasn't asked or
 * didn't answer ([releases] null).
 */
export const uncontestedAlbumYear = (
  album: string | null,
  edition: number | undefined,
  releases: readonly { readonly title: string; readonly year: number | null }[] | null,
): number | null => {
  if (album === null || releases === null) return null;
  const own = releases.filter(({ title }) => isSameEdition(title, album));
  const years = (listed: typeof releases) => listed.flatMap(({ year }) => year ?? []);
  if (edition === undefined) return agreedAlbumYear(years(own));
  return years(own.length > 0 ? own : releases).every((year) => year === edition) ? edition : null;
};

/** What [song] lacks that Fix Song can fill in, problem by problem (Library health counts these). */
export const songLacks = (
  song: IndexedTags,
): {
  readonly cover: boolean;
  readonly genre: boolean;
  readonly lyrics: boolean;
  readonly place: boolean;
} => ({
  cover: lacksCover(song),
  genre: !!song.genreReplacement || lacksGenre(song),
  lyrics: !song.hasLyrics,
  place: lacksPlace(song),
});

/**
 * Which of [songs] Fix Song works on: those it can do something for
 * (`canFixSong`), in the order given, each file once. The others are skipped
 * (and counted for the summary, each file once), so running it again on the
 * whole Library only does new or incomplete songs. Songs started while a run
 * goes on join it: the files [given] holds (those the run was given already,
 * fixed or skipped) are left out, not counted again.
 */
export const songsToFix = <S extends IndexedTags>(
  songs: readonly S[],
  given: ReadonlySet<string> = new Set(),
): { readonly fix: S[]; readonly skipped: number } => {
  const seen = new Set<string>();
  const fix: S[] = [];
  let skipped = 0;
  for (const song of songs) {
    if (song.path != null) {
      if (given.has(song.path) || seen.has(song.path)) continue;
      seen.add(song.path);
    }
    if (canFixSong(song)) fix.push(song);
    else skipped += 1;
  }
  return { fix, skipped };
};

/**
 * Which services Fix Song asks about [song]: LRCLIB only when it has no
 * lyrics, Deezer only when it lacks a track number, a year, a cover or a
 * checked explicit flag (its search's match carries the flag, so that needs
 * no request of its own). A request whose answer couldn't fill anything isn't made. Neither is
 * asked for the genre, which Wave decides from every source (`classifyGenre`).
 */
export const fixLookups = (
  song: IndexedTags,
): { readonly lyrics: boolean; readonly deezer: boolean } => ({
  lyrics: !song.hasLyrics,
  deezer: lacksPlace(song) || lacksFlag(song) || lacksCover(song),
});

/** The services Fix Song asks about [song] (`fixLookups`), LRCLIB first. */
export const fixServices = (song: IndexedTags): FixSongsService[] => {
  const ask = fixLookups(song);
  return [...(ask.lyrics ? ["LRCLIB" as const] : []), ...(ask.deezer ? ["Deezer" as const] : [])];
};

/**
 * Which of Deezer's requests after its search Fix Song makes for [song], now
 * that [match] is the song: the album for a missing year when it is the
 * song's own (only then is its year the song's);
 * the tracklist for a missing track number, on the song's own album.
 */
export const deezerFollowUps = (
  song: IndexedTags,
  match: DeezerMatch,
): { readonly album: boolean; readonly tracklist: boolean } => ({
  album: lacks(song.year) && match.onSongsAlbum,
  tracklist: lacks(song.trackNumber) && match.onSongsAlbum,
});

/**
 * What of [found] to write into [song]: only what it lacks. Lyrics, a genre,
 * a track number (with its disc), a year or an explicit flag (explicit or
 * clean, from a YT Music download or another app) the song has are never
 * replaced, so a file tagged by hand keeps its values even when a lookup
 * matched the wrong release. Only a song that moves to another album ([FoundTags.albumArtist])
 * takes that album's place whole. Nothing left means there's nothing to write.
 */
export const missingTags = (found: FoundTags, song: IndexedTags): FoundTags => {
  const video = song.albumless === "video" && found.album !== undefined;
  // A music video's thumbnail is the video's, never a cover the owner chose: its album's replaces it.
  const cover = (lacksCover(song) || video) && found.coverUrl !== undefined;
  const moves = found.album !== undefined && found.albumArtist !== undefined;
  return {
    lyrics: song.hasLyrics ? null : found.lyrics,
    genre: lacksGenre(song) ? found.genre : null,
    trackNumber: moves || lacks(song.trackNumber) ? found.trackNumber : null,
    discNumber: moves || lacks(song.trackNumber) ? found.discNumber : null,
    year: moves || lacks(song.year) ? found.year : null,
    explicit: lacksFlag(song) ? found.explicit : "unknown",
    ...(cover ? { coverUrl: found.coverUrl } : {}),
    ...(video || moves ? { album: found.album } : {}),
    ...(moves ? { albumArtist: found.albumArtist } : {}),
    ...(cover && video && !lacksCover(song) ? { replaceCover: true } : {}),
  };
};

/**
 * Whether Deezer answered [found] for a music video downloaded as a song ([song]) without its
 * album: it doesn't have it, so Fix Song asks no more (the index keeps it). A lookup that failed
 * (offline, Deezer down) isn't an answer.
 */
export const videoAlbumNotFound = (song: IndexedTags, found: FoundTags): boolean =>
  song.albumless === "video" && found.deezerAnswered === true && found.album === undefined;

/** How a run over many songs ended early, and how many songs it didn't get to. */
export interface TagLookupStop {
  readonly stopped: "cancelled" | "unreachable";
  readonly left: number;
  /** Unreachable: the services that didn't answer (`unreachableServices`), when known. */
  readonly services?: readonly FixSongsService[];
}

/** Songs named in a summary's list; the rest are counted. */
const NAMED_SONGS = 5;

/** The tags of [written] that went to [where], by name: "genre", "track number", "year", "explicit flag". */
const tagsWent = (copy: FixSongsText, written: TagWriteReport, where: TagDestination): string[] => [
  ...(written.genre === where ? [copy.tags.genre] : []),
  ...(written.trackNumber === where ? [copy.tags.trackNumber] : []),
  ...(written.year === where ? [copy.tags.year] : []),
  ...(written.explicit === where ? [copy.tags.explicit] : []),
  ...(written.cover === where ? [copy.tags.cover] : []),
  ...(written.album === where ? [copy.tags.album] : []),
];

/**
 * The app log's line after the quiet Fix Song run on the music videos downloaded as songs that
 * the duplicate check left (#1952): how many it asked about and how each went, and why it
 * stopped early.
 */
// not UI text: the app log's line
export const videoAlbumsLine = (
  outcomes: readonly SongTagOutcome[],
  end: "done" | "unreachable",
): string => {
  const count = (kind: SongTagOutcome["kind"]) =>
    outcomes.filter((outcome) => outcome.kind === kind).length;
  return (
    `Music videos without an album, looked up on Deezer: ${outcomes.length} asked, ` +
    `${count("updated")} fixed, ${count("notFound")} not found, ${count("failed")} failed` +
    (end === "unreachable" ? "; stopped, Deezer couldn't be reached" : "")
  );
};

/** What one song got, as a sentence about it. */
const describeUpdate = (copy: FixSongsText, title: string, written: TagWriteReport) => {
  if (written.lyrics === "sidecar")
    return {
      title: copy.songFixed,
      message: copy.savedAsLrc(tagsWent(copy, written, "notWritten")),
    };
  const filled = [
    ...(written.lyrics === "none" ? [] : [copy.tags.lyrics]),
    ...tagsWent(copy, written, "tags"),
  ];
  return { title: copy.songFixed, message: copy.filledIn(filled, title) };
};

/**
 * The message after Fix Song on [results] (in order): what one song got, or
 * for several the fixed / not found / failed counts and the songs whose
 * lyrics went into a sidecar `.lrc`. [stop] says why a run ended early;
 * [skipped] counts the songs left out as already having lyrics, a genre, a
 * track number, a year and an explicit flag (`songsToFix`). It reads in
 * [catalogue]'s language.
 */
export const describeTagLookups = (
  results: readonly { readonly title: string; readonly outcome: SongTagOutcome }[],
  stop?: TagLookupStop,
  skipped = 0,
  { fixSongs: copy }: Catalogue = en,
): { readonly title: string; readonly message: string } => {
  if (results.length === 0 && stop === undefined && skipped > 0)
    return { title: copy.nothingToFix, message: copy.allComplete(skipped) };
  const only = results.length === 1 && stop === undefined && skipped === 0 ? results[0] : undefined;
  if (only !== undefined) {
    const { title, outcome } = only;
    switch (outcome.kind) {
      case "updated":
        return describeUpdate(copy, title, outcome.written);
      case "notFound":
        return { title: copy.nothingFound, message: copy.nothingFoundFor(title) };
      case "failed":
        return failure(copy, outcome.reason, title);
    }
  }
  const tally = { updated: 0, notFound: 0, failed: 0 };
  const sidecars: string[] = [];
  for (const { title, outcome } of results) {
    tally[outcome.kind] += 1;
    if (outcome.kind === "updated" && outcome.written.lyrics === "sidecar") sidecars.push(title);
  }
  const paragraphs = [copy.tally(tally.updated, tally.notFound, tally.failed)];
  if (skipped > 0) paragraphs.push(copy.skipped(skipped));
  if (sidecars.length > 0)
    paragraphs.push(copy.sidecars(sidecars.slice(0, NAMED_SONGS), sidecars.length - NAMED_SONGS));
  if (stop !== undefined)
    paragraphs.push(copy.notLookedUp(stop.left, stop.stopped === "unreachable"));
  return {
    title: stop === undefined ? copy.songsFixed : copy.stopped,
    message: paragraphs.join("\n\n"),
  };
};

/** What one song's Fix Song came to, as a toast says it. */
const toastAboutSong = (copy: FixSongsText, title: string, outcome: SongTagOutcome): string => {
  switch (outcome.kind) {
    case "updated":
      return outcome.written.lyrics === "sidecar"
        ? copy.toast.fixedAsLrc(title)
        : copy.toast.fixed(title);
    case "notFound":
      return copy.toast.nothingFoundFor(title);
    case "failed":
      return failure(copy, outcome.reason, title).title;
  }
};

/**
 * The one line a toast says after Fix Song on [results], taking the same
 * [stop] and [skipped] as `describeTagLookups`: what one song came to, or for
 * a run the counts that aren't zero ("Fixed 3 songs · 1 not found"). The
 * details (which songs got an .lrc file) are `describeTagLookups`'s.
 */
export const tagLookupsToast = (
  results: readonly { readonly title: string; readonly outcome: SongTagOutcome }[],
  stop?: TagLookupStop,
  skipped = 0,
  { fixSongs: copy }: Catalogue = en,
): string => {
  if (results.length === 0 && stop === undefined && skipped > 0) return copy.nothingToFix;
  const only = results.length === 1 && stop === undefined && skipped === 0 ? results[0] : undefined;
  if (only !== undefined) return toastAboutSong(copy, only.title, only.outcome);
  const tally = { updated: 0, notFound: 0, failed: 0 };
  for (const { outcome } of results) tally[outcome.kind] += 1;
  const parts = [
    tally.updated === 0 ? copy.toast.nothingFixed : copy.toast.fixedSongs(tally.updated),
  ];
  if (tally.notFound > 0) parts.push(copy.toast.notFound(tally.notFound));
  if (tally.failed > 0) parts.push(copy.toast.failed(tally.failed));
  if (skipped > 0) parts.push(copy.toast.complete(skipped));
  if (stop !== undefined)
    parts.push(copy.toast.notLookedUp(stop.left, stop.stopped === "unreachable"));
  return parts.join(" · ");
};

/** Whether [rank] comes before [other], comparing field by field (lower is better). */
const isBetter = (rank: readonly number[], other: readonly number[]): boolean => {
  for (let i = 0; i < rank.length; i += 1) {
    const a = rank[i] ?? 0;
    const b = other[i] ?? 0;
    if (a !== b) return a < b;
  }
  return false;
};

/** Rebuild the unfinished selection in its original order from the current Library. */
export const resumeFixSongs = <S extends IndexedTags & { readonly path: string }>(
  paths: readonly string[],
  done: number,
  library: readonly S[],
) => {
  const current = new Map(library.map((song) => [song.path, song]));
  const pending: S[] = [];
  for (const path of paths.slice(done)) {
    const song = current.get(path);
    if (song) pending.push(song);
  }
  const { fix } = songsToFix(pending);
  return { fix, skipped: paths.length - done - fix.length };
};
