/**
 * Opens an album or artist page where Core's `pageDestination` says: the
 * Library's page when the Library has it, else the YouTube Music page. Every
 * opener of a YouTube Music album or artist page goes through here.
 *
 * The Library is asked in memory (`libraryRows`, kept by Search's index for
 * the session), so a tap reads nothing before it navigates. Before those rows
 * are read, a tap opens the YouTube Music page, as it did before #2579.
 */
import {
  pageDestination,
  pageLibrary,
  type PageDestination,
  type PageLibrary,
  type PageTap,
} from "@wave/core";
import type { AlbumRow, ArtistRow } from "@wave/client";

import { ytMusicEnabled } from "@/settings/ytMusic";
import { openYtAlbum, openYtArtist, openYtArtistNamed, type YtListHead } from "@/ytmusic/routes";
import { libraryRows, type LibraryRows } from "@/library/libraryRows";
import { openAlbum, openArtist } from "@/library/routes";

export type LibraryPageDestination = PageDestination<AlbumRow, ArtistRow>;

let built: {
  readonly rows: LibraryRows;
  readonly library: PageLibrary<AlbumRow, ArtistRow>;
} | null = null;

/** The Library as the decision asks it, built once per Library rows; null before they're read. */
const libraryNow = (): PageLibrary<AlbumRow, ArtistRow> | null => {
  const rows = libraryRows();
  if (rows === null) return null;
  if (built?.rows.artists !== rows.artists || built.rows.albums !== rows.albums)
    built = { rows, library: pageLibrary(rows.artists, rows.albums) };
  return built.library;
};

/** Where [tap] leads now (Core's `pageDestination`), or undefined for nowhere. */
export const pageDestinationNow = (tap: PageTap): LibraryPageDestination | undefined =>
  pageDestination(tap, { library: libraryNow(), enabled: ytMusicEnabled() });

/** What the opener drew, heading the page until it's read. */
export interface PageHead {
  /** A YouTube Music album page's head. */
  readonly album?: YtListHead;
  /** A YouTube Music artist page's cover. */
  readonly cover?: string | null;
  /** A YouTube Music artist found by name, opened while offline (its quiet line says so). */
  readonly offline?: boolean;
}

/** Opens [destination]'s page. */
export const openPage = (destination: LibraryPageDestination, head: PageHead = {}): void => {
  switch (destination.kind) {
    case "album":
      return openAlbum(destination.album.id, destination.album, {
        integrated: destination.integrated,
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

/**
 * Opens the page [tap] leads to; returns where it went, undefined when nowhere
 * (YT Music off, or an album whose YouTube Music page isn't known yet).
 */
export const openPageFor = (tap: PageTap, head?: PageHead): LibraryPageDestination | undefined => {
  const destination = pageDestinationNow(tap);
  if (destination !== undefined) openPage(destination, head);
  return destination;
};

/**
 * A streamed song's Go to Album: the Library album when the Library has it,
 * opened integrated, else its YouTube Music page [browseId], headed with what
 * the song knows of its album until the page is read.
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
  openPageFor(
    { kind: "album", title, artists: song.artists ?? [], browseId },
    { album: { title, line: "", artworkUrl: song.artworkUrl ?? null } },
  );
};
