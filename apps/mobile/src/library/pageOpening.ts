/**
 * Opens an album or artist page where Core's `pageDestination` says: the
 * Library's page when the Library has it, else the YouTube Music page. Every
 * opener of a YouTube Music album or artist page goes through here.
 *
 * The Library is asked in memory (`libraryRows`, kept by Search's index for
 * the session), so a tap reads nothing before it navigates. Before those rows
 * are in memory (the app just started), a tap reads only the rows under the
 * names and the album id it carries, by index.
 */
import {
  pageDestination,
  pageLibrary,
  STREAMED_ARTIST_WAIT_MS,
  type PageDestination,
  type PageLibrary,
  type PageTap,
} from "@wave/core";
import type { AlbumRow, ArtistRow } from "@wave/client";

import { ytMusicEnabled } from "@/settings/ytMusic";
import { openYtAlbum, openYtArtist, openYtArtistNamed, type YtListHead } from "@/ytmusic/routes";
import { libraryRows, type LibraryRows } from "@/library/libraryRows";
import { readNamedRows } from "@/library/readNamedRows";
import { currentPath, openAlbum, openArtist } from "@/library/routes";
import { isNowPlayingShown } from "@/nowPlaying/sheet";

export type LibraryPageDestination = PageDestination<AlbumRow, ArtistRow>;

let built: {
  readonly rows: LibraryRows;
  readonly library: PageLibrary<AlbumRow, ArtistRow>;
} | null = null;

/** The Library as the decision asks it, built once per Library rows; null before they're in memory. */
const libraryNow = (): PageLibrary<AlbumRow, ArtistRow> | null => {
  const rows = libraryRows();
  if (rows === null) return null;
  if (built?.rows.artists !== rows.artists || built.rows.albums !== rows.albums)
    built = { rows, library: pageLibrary(rows.artists, rows.albums) };
  return built.library;
};

/**
 * What the Library has under [tap]'s names and id, read from the database; null when
 * it can't be read, or not within the menus' short deadline.
 */
const libraryUnder = async (tap: PageTap): Promise<PageLibrary<AlbumRow, ArtistRow> | null> => {
  const names = tap.kind === "album" ? tap.artists : [tap.name];
  const albumId = tap.kind === "album" ? (tap.libraryId ?? null) : null;
  if (names.length === 0 && albumId === null) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), STREAMED_ARTIST_WAIT_MS);
  });
  const rows = await Promise.race([readNamedRows(names, albumId).catch(() => null), late]);
  clearTimeout(timer);
  return rows === null ? null : pageLibrary(rows.artists, rows.albums);
};

/**
 * Runs [then] with where [tap] leads (Core's `pageDestination`), and whether the Library could be
 * asked: before this returns while the Library is in memory, else once the tap's names are read.
 */
export const withPageDestination = async <A>(
  tap: PageTap,
  then: (destination: LibraryPageDestination | undefined, libraryRead: boolean) => A,
): Promise<Awaited<A>> => {
  const library = libraryNow() ?? (await libraryUnder(tap));
  return await then(pageDestination(tap, { library, enabled: ytMusicEnabled() }), library !== null);
};

/** What the opener drew, heading the page until it's read. */
export interface PageHead {
  /** A YouTube Music album page's head. */
  readonly album?: YtListHead;
  /** A YouTube Music artist page's cover. */
  readonly cover?: string | null;
  /** A YouTube Music artist found by name, opened while offline (its quiet line says so). */
  readonly offline?: boolean;
  /** A Library album opens even over itself (`DetailOpening.again`). */
  readonly again?: boolean;
}

/** Opens [destination]'s page. */
export const openPage = (destination: LibraryPageDestination, head: PageHead = {}): void => {
  switch (destination.kind) {
    case "album":
      return openAlbum(destination.album.id, destination.album, {
        integrated: destination.integrated,
        ...(head.again === true ? { again: true } : {}),
      });
    case "artist":
      return openArtist(destination.artist.id, destination.artist, {
        integrated: destination.integrated,
      });
    case "yt-album":
      return openYtAlbum(destination.browseId, head.album);
    case "yt-artist":
      return destination.browseId === null
        ? openYtArtistNamed(destination.name, head.offline === true)
        : openYtArtist(destination.browseId, destination.name, head.cover);
  }
};

/** The last tap `openPageFor` was given: only it opens a page. */
let lastTap: PageTap | null = null;

/**
 * How a tap ended (`openPageOf`): its page opened; another tap or screen came first; there is no
 * page to open, the Library read (`none`) or not (`unread`).
 */
export type PageOpened = "opened" | "passed" | "none" | "unread";

/**
 * Opens the page [tap] leads to (`withPageDestination`), and gives how it ended. A tap that had
 * to read opens nothing once another tap came after it or its screen was left.
 */
export const openPageOf = (tap: PageTap, head?: PageHead): Promise<PageOpened> => {
  lastTap = tap;
  const from = currentPath();
  return withPageDestination(tap, (destination, libraryRead) => {
    if (lastTap !== tap || currentPath() !== from) return "passed";
    if (destination === undefined) return libraryRead ? "none" : "unread";
    openPage(destination, head);
    return "opened";
  });
};

/**
 * `openPageOf`, giving whether the tap is settled: not for an album whose YouTube Music page isn't
 * known yet, which the opener finds.
 */
export const openPageFor = async (tap: PageTap, head?: PageHead): Promise<boolean> => {
  const ended = await openPageOf(tap, head);
  return ended === "opened" || ended === "passed";
};

/**
 * A streamed song's Go to Album: the Library album when the Library has one of
 * that title by an artist of the song, else its YouTube Music page [browseId],
 * headed with what the song knows of its album until the page is read. The page
 * names the album's own artists, so it gives way to the Library album of a
 * compilation or a guest's song (`useLibraryAlbumInstead`). An integrated Library album's
 * streamed songs lead to that same album, which opens again unless it was under Now Playing.
 */
export const openStreamedSongAlbum = (
  song: {
    readonly album?: string | null;
    readonly artists?: readonly string[] | null;
    readonly artworkUrl?: string | null;
  },
  browseId: string,
): void => {
  const title = song.album ?? "";
  void openPageFor(
    { kind: "album", title, artists: song.artists ?? [], browseId },
    {
      album: { title, line: "", artworkUrl: song.artworkUrl ?? null },
      ...(isNowPlayingShown() ? {} : { again: true }),
    },
  );
};
