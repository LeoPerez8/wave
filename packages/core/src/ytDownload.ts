/**
 * Downloading a YT Music song into the Library (docs/spec.md, "YT Music"):
 * where the file goes and the tags it gets. The native journal acquires the
 * audio from the M4A YouTube Music serves, as served. The existing writer
 * and scanner publish it. Optional catalog metadata never establishes quality.
 */

import { advisoryTag } from "./explicit.ts";
import { sharesArtist } from "./recordingMatch.ts";
import { isSameSpelledArtist, isSameSpelledTitle } from "./recordingSpelling.ts";
import {
  healthSearch,
  isSameAlbumName,
  isSameEdition,
  pickAlbumCut,
  songLookup,
  type FoundTags,
  type IndexedTags,
  type SongLookup,
} from "./lyricsAndGenre.ts";
import type { SavedLyrics } from "./onlineLyrics.ts";
import type { DownloadSource } from "./downloadSource.ts";
import { normalizeSearchText } from "./search.ts";
import { joinArtists, type YtSong } from "./ytMusic.ts";
import { isWithin } from "./scanRoots.ts";

/** A song on a YT Music album page. */
export interface YtAlbumTrack {
  readonly videoId: string;
  readonly title: string;
  /** Its number on the album, when the page says. */
  readonly trackNumber: number | null;
  readonly discNumber?: number | null;
}

/** A YT Music album page: what a download's tags need from it. */
export interface YtAlbum {
  readonly title: string;
  /** Who the album is credited to, in order; may be empty. */
  readonly artists: readonly string[];
  readonly year: number | null;
  readonly artworkUrl: string | null;
  readonly tracks: readonly YtAlbumTrack[];
}

/** The tags a downloaded song's file gets, and the cover to embed. */
export interface YtDownloadTags {
  readonly title: string;
  readonly artist: string;
  readonly album: string | null;
  readonly albumArtist: string;
  readonly year: number | null;
  readonly trackNumber: number | null;
  readonly discNumber: number | null;
  readonly genre: string | null;
  /** LRC for synced lyrics, plain text otherwise. */
  readonly lyrics: string | null;
  readonly artworkUrl: string | null;
  /**
   * The advisory tag (`ITUNESADVISORY`, MP4 `rtng`, Core's `advisoryTag`): 1
   * explicit, 0 checked and clean; null writes none.
   */
  readonly advisory: 0 | 1 | null;
  /**
   * The song's first-release date for its original-date tag (`releaseTagDate`); null or
   * absent writes none. A quality replacement keeps the old file's own tag over it.
   */
  readonly releaseDate?: string | null;
  /**
   * A quality replacement's old file: the new one keeps every other tag it
   * has (composer, comments, BPM, every genre value…) under the ones above.
   */
  readonly keepTagsOf?: string;
}

/** The side of the cover a download embeds, in pixels. */
export const COVER_SIZE = 1200;

/**
 * [url] asking YouTube Music's image server for a [COVER_SIZE] square: its
 * covers carry their size (`=w120-h120-l90-rj`). Other images stay as they are.
 */
export const largeCover = (url: string): string =>
  url.replace(/=w\d+-h\d+(?=[-?]|$)/, `=w${COVER_SIZE}-h${COVER_SIZE}`);

/** [song] on its album page: the same video, else the same title (the page may list another video of it). */
const albumTrack = (
  song: Pick<YtSong, "videoId" | "title">,
  album: YtAlbum,
): YtAlbumTrack | undefined => {
  const byVideo = album.tracks.find((track) => track.videoId === song.videoId);
  if (byVideo !== undefined) return byVideo;
  const title = normalizeSearchText(song.title);
  return album.tracks.find((track) => normalizeSearchText(track.title) === title);
};

/** Where a song sits on its album, and the album's year; each null when unknown. */
export interface YtAlbumPlace {
  readonly trackNumber: number | null;
  readonly discNumber: number | null;
  readonly year: number | null;
}

/** A place from a search's releases, and what they disagreed on. */
export interface YtReleasePlace extends YtAlbumPlace {
  readonly disputed: { readonly trackNumber: boolean; readonly year: boolean };
}

/**
 * Where the file of [song], downloaded from YouTube Music, sits on the [album] page its own video
 * names, and that album's year. Null when the file is tagged with another album: a number and a
 * year describe one release.
 */
export const ytAlbumPlace = (
  song: { readonly videoId: string; readonly title: string; readonly album: string },
  album: YtAlbum,
): YtAlbumPlace | null => {
  if (!isSameAlbumName(song.album, album.title)) return null;
  const track = albumTrack(song, album);
  return {
    trackNumber: track?.trackNumber ?? null,
    discNumber: track?.discNumber ?? null,
    year: album.year,
  };
};

/** How many of a search's releases under one album's name are read for a song. */
const ALBUM_RELEASES = 3;

/** What to search YouTube Music's albums for to find [song]'s: its first artist and album, bare. */
export const ytAlbumQuery = (song: SongLookup): string => {
  const bare = (text: string) => text.replace(/\s*[([][^)\]]*[)\]]/gu, "").trim() || text;
  return `${bare(healthSearch(song).artist)} ${bare(song.album ?? "")}`.trim();
};

/**
 * The [found] albums that are [song]'s: its album's name, in any script, by its artist, the
 * album's own edition before others.
 */
export const songsYtAlbums = <
  A extends { readonly title: string; readonly artists: readonly string[] },
>(
  song: SongLookup,
  found: readonly A[],
): A[] => {
  const named = (title: string) => ({ title, credit: "", album: null, durationMs: 0 });
  return found
    .filter(
      ({ title, artists }) =>
        song.album !== null &&
        (isSameAlbumName(title, song.album) ||
          isSameSpelledTitle(named(title), named(song.album))) &&
        artists.some(
          (artist) => sharesArtist(artist, song.artist) || isSameSpelledArtist(artist, song.artist),
        ),
    )
    .sort((a, b) => ownEdition(song, b) - ownEdition(song, a))
    .slice(0, ALBUM_RELEASES);
};

const ownEdition = (song: SongLookup, { title }: { readonly title: string }): number =>
  isSameEdition(title, song.album ?? "") ? 1 : 0;

/**
 * Where [song] sits on its album, and the album's year, from the YouTube Music [pages] of the
 * releases `songsYtAlbums` gave that have the song on them. The album's own edition counts before
 * others, which give no year, then releases as long as the file. What they disagree on is null and
 * [disputed]: which one the file is from is unknown, so no other source may settle it.
 */
export const ytReleasePlace = (
  song: SongLookup,
  pages: readonly (Omit<YtAlbum, "tracks"> & {
    readonly tracks: readonly (YtAlbumTrack & { readonly durationMs: number | null })[];
  })[],
): YtReleasePlace | null => {
  const found = pages.flatMap((page) => {
    const cuts = page.tracks.map((track) => ({
      ...track,
      artist: song.artist,
      durationMs: track.durationMs ?? 0,
    }));
    const cut = pickAlbumCut(song, page.title, cuts);
    return cut === null ? [] : [{ cut, year: page.year, own: ownEdition(song, page) === 1 }];
  });
  const own = found.filter((place) => place.own);
  const edition = own.length > 0 ? own : found;
  const close = edition.filter(({ cut }) => cut.close);
  const places = close.length > 0 ? close : edition;
  const [first] = places;
  if (first === undefined) return null;
  const sameYear = places.every(({ year }) => year === first.year);
  const sameNumber = places.every(({ cut }) => cut.trackNumber === first.cut.trackNumber);
  return {
    trackNumber: sameNumber ? first.cut.trackNumber : null,
    discNumber: sameNumber ? (first.cut.discNumber ?? null) : null,
    year: first.own && sameYear ? first.year : null,
    disputed: { trackNumber: !sameNumber, year: !sameYear },
  };
};

/** YouTube Music's lyrics as a file keeps them: Unix line ends, no blank edges; null when empty. */
const tidyLyrics = (text: string | null): string | null => {
  const tidy = text?.replace(/\r\n?/g, "\n").trim() ?? "";
  return tidy === "" ? null : tidy;
};

/**
 * The tags for a downloaded [song]: its title and artists, its [album]
 * page's title, artists, year and the song's number there (the song's own
 * album and artists without the page), and the genre and lyrics [found] the
 * way Fix Song finds them, whose track number and year stand in
 * for what the page doesn't give. YouTube Music's own lyrics ([ytLyrics],
 * plain text) are the fallback. Lyrics the Lyrics view found for the song's
 * video ([saved]) come first, and the download doesn't ask for them again
 * (`ytDownloadHas`); a remembered miss leaves them to the download's own
 * search.
 */
export const ytDownloadTags = (
  song: YtSong,
  album: YtAlbum | null,
  found: FoundTags | null,
  ytLyrics: string | null,
  saved: SavedLyrics | null = null,
): YtDownloadTags => {
  const artist = joinArtists(song.artists);
  const cover = album?.artworkUrl ?? song.artworkUrl;
  const onPage = album === null ? undefined : albumTrack(song, album);
  // The number and its disc come from one source: the album page, else Deezer.
  const place =
    onPage?.trackNumber != null
      ? { trackNumber: onPage.trackNumber, discNumber: onPage.discNumber ?? null }
      : { trackNumber: found?.trackNumber ?? null, discNumber: found?.discNumber ?? null };
  return {
    title: song.title,
    artist,
    album: album?.title ?? song.album,
    albumArtist: album !== null && album.artists.length > 0 ? joinArtists(album.artists) : artist,
    year: album?.year ?? found?.year ?? null,
    ...place,
    genre: found?.genre ?? null,
    lyrics:
      (saved?.kind === "found" ? saved.lyrics.text : null) ??
      found?.lyrics?.text ??
      tidyLyrics(ytLyrics),
    artworkUrl: cover === null ? null : largeCover(cover),
    advisory: advisoryTag(song.explicit),
  };
};

/**
 * The tags for a song downloaded as a listing gave it (Spotify's, an
 * unsearched entry's), with no YouTube Music video: `ytDownloadTags` without
 * an album page, its explicit flag the one Deezer's match [found] gives. The
 * song's own flag is a placeholder nothing checked, so with no match it gets
 * no advisory tag and Fix Song can still fill it in.
 */
export const listedSongTags = (song: YtSong, found: FoundTags | null): YtDownloadTags => ({
  ...ytDownloadTags(song, null, found, null),
  advisory: advisoryTag(found?.explicit ?? "unknown"),
});

/**
 * What a download already has when it's looked up (Fix Song's `fixLookups`
 * decides what's asked): nothing, but the lyrics the Lyrics view found for
 * its video ([saved]), which aren't asked for again on LRCLIB or YT Music. A
 * remembered miss isn't lyrics: the download searches as it would.
 */
export const ytDownloadHas = (saved: SavedLyrics | null): IndexedTags => ({
  hasLyrics: saved?.kind === "found",
  genre: null,
  trackNumber: null,
  year: null,
  explicit: "unknown",
});

/**
 * What Fix Song's lookup sends for a download: its title, its
 * first artist (the services credit features in the title), its album and
 * length. Null for a song that is never looked up (see `songLookup`).
 */
export const ytDownloadLookup = (song: YtSong, album: YtAlbum | null): SongLookup | null =>
  songLookup({
    title: song.title,
    artist: song.artists[0] ?? "",
    album: album?.title ?? song.album ?? "",
    durationMs: song.durationMs ?? 0,
  });

/**
 * The music folder downloads go into: the default scan root (`Music`) while
 * it's there, else the first folder the owner picked; null without any.
 */
export const ytDownloadRoot = (
  roots: readonly { readonly path: string; readonly isDefault: boolean }[],
): string | null => (roots.find((root) => root.isDefault) ?? roots[0])?.path ?? null;

/**
 * The file each source saves, never re-encoded: a local MP3 or,
 * YouTube Music's AAC in the M4A it serves.
 */
const EXTENSIONS: { readonly [S in DownloadSource]: string } = { mp3: "mp3", youtube: "m4a" };

/** What the file's place depends on. */
export interface YtDownloadPlace {
  readonly title: string;
  readonly artist: string;
  readonly album: string | null;
  readonly albumArtist: string | null;
  readonly trackNumber: number | null;
  readonly discNumber?: number | null;
}

/** Where a download is saved: the folder, the file's name and both together. */
export interface YtDownloadTarget {
  readonly folder: string;
  readonly fileName: string;
  readonly path: string;
}

/**
 * The longest name a folder or file gets, in UTF-8 bytes: storage allows 255
 * (ext4, f2fs, exFAT), less the room the native side needs for a temp name
 * while downloading or a " (2)" when the name is taken.
 */
const MAX_NAME_BYTES = 240;

/** Characters FAT/exFAT cards (and some of Android's own checks) refuse in names, and controls. */
// oxlint-disable-next-line no-control-regex -- control characters are exactly what's matched
const UNSAFE = /[/\\:*?"<>|\u0000-\u001f\u007f]/g;

const utf8Length = (codePoint: number): number =>
  codePoint < 0x80 ? 1 : codePoint < 0x800 ? 2 : codePoint < 0x10000 ? 3 : 4;

/** [text] cut to at most [maxBytes] of UTF-8, never inside a character. */
const fitBytes = (text: string, maxBytes: number): string => {
  let bytes = 0;
  let end = 0;
  for (const char of text) {
    bytes += utf8Length(char.codePointAt(0) ?? 0);
    if (bytes > maxBytes) break;
    end += char.length;
  }
  return text.slice(0, end);
};

/** No leading dot (a hidden name, which scans skip) and no trailing dot or space (Windows-style storage drops them). */
const tidyEnds = (name: string): string =>
  name
    .trim()
    .replace(/^\.+/, "")
    .replace(/[. ]+$/, "");

/**
 * [text] as a folder or file name: unsafe characters become "_", it isn't
 * hidden and fits in [maxBytes]; "Unknown" when nothing is left.
 */
// not UI text: a file or folder name on disk
const safeName = (text: string, maxBytes = MAX_NAME_BYTES): string => {
  const name = tidyEnds(fitBytes(tidyEnds(text.replace(UNSAFE, "_")), maxBytes));
  return name === "" ? "Unknown" : name;
};

const byteLength = (text: string): number => {
  let bytes = 0;
  for (const char of text) bytes += utf8Length(char.codePointAt(0) ?? 0);
  return bytes;
};

/**
 * Where a downloaded song goes: the Library's own tree,
 * `<root>/<album artist>/<album>/`, named after its title, after its track
 * number when known ("08 Title.mp3"), with the extension of the file its
 * [source] saves ("08 Title.m4a" from YouTube Music). Names are made safe for
 * the storage: see `safeName`. The PC job that organizes the music folder
 * names files with this too, so a download lands next to the album's other
 * songs.
 */
export const ytDownloadTarget = (
  root: string,
  song: YtDownloadPlace,
  source: DownloadSource = "mp3",
): YtDownloadTarget => {
  const folders = [safeName(song.albumArtist ?? song.artist)];
  if (song.album !== null) folders.push(safeName(song.album));
  const folder = [root.replace(/\/+$/, ""), ...folders].join("/");
  const number = song.trackNumber === null ? "" : `${String(song.trackNumber).padStart(2, "0")} `;
  const suffix = `.${EXTENSIONS[source]}`;
  const title = safeName(song.title, MAX_NAME_BYTES - byteLength(number) - byteLength(suffix));
  const fileName = `${number}${title}${suffix}`;
  return { folder, fileName, path: `${folder}/${fileName}` };
};

/** Prefer the default root, then owner roots, checking the actual destination against exclusions. */
export const ytDownloadDestination = (
  roots: readonly { readonly path: string; readonly isDefault: boolean }[],
  excluded: readonly string[],
  song: YtDownloadPlace,
  source: DownloadSource,
): YtDownloadTarget | null => {
  const ordered = [
    ...roots.filter((root) => root.isDefault),
    ...roots.filter((root) => !root.isDefault),
  ];
  for (const root of ordered) {
    const target = ytDownloadTarget(root.path, song, source);
    if (!excluded.some((folder) => isWithin(target.path, folder))) return target;
  }
  return null;
};
