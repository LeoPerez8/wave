import { type Href } from "expo-router";
import { router } from "@/lib/timingRouter";
import { useState } from "react";

import { openingArtist, openedArtistCover } from "./openedArtist";
import { discoverMixDestination } from "./discoverMixDestination";
import { keepYtPlaylistHead } from "./ytPlaylistHeads";

/** What the opener knew about the album or playlist it opens, for that screen's first frame. */
export interface YtListHead {
  readonly title: string;
  /** Who made it: the artists, or the playlist's maker. */
  readonly line: string;
  readonly artworkUrl: string | null;
}

export type YtListScreen = "yt-album" | "yt-playlist";

let opening:
  { readonly screen: YtListScreen; readonly id: string; readonly head: YtListHead } | undefined;

const open = (screen: YtListScreen, id: string, head: YtListHead | undefined): void => {
  opening = head === undefined ? undefined : { screen, id, head };
  router.push(`/library/${screen}/${encodeURIComponent(id)}` as Href);
};

/**
 * Opens a YT Music album's songs (its `MPREb_…` page), on the Library stack; with no [head]
 * (a shared album link, nothing read yet) the page heads itself once it's read.
 */
export const openYtAlbum = (browseId: string, head?: YtListHead): void =>
  open("yt-album", browseId, head);

/**
 * Opens a YT Music playlist's songs ([playlistId], without the `VL` its page adds), on the
 * Library stack. [head] is kept for Recently played's card unless [read] is false: an opener
 * that only stands in for the playlist's head (that card before the page was ever read). The
 * page keeps its own head once it's read either way.
 */
export const openYtPlaylist = (
  playlistId: string,
  head: YtListHead,
  { read = true }: { readonly read?: boolean } = {},
): void => {
  if (read) keepYtPlaylistHead(playlistId, head);
  open("yt-playlist", playlistId, head);
};

/**
 * The browse id of the YT Music album page at [pathname], or null when it
 * isn't one, so a YT Music song's Go to Album leaves it out (Core's
 * `ytSongActions`).
 */
export const ytAlbumPageHere = (pathname: string): string | null => {
  const prefix = "/library/yt-album/";
  if (!pathname.startsWith(prefix)) return null;
  const segment = pathname.slice(prefix.length);
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

/** What the opener knew about [id], read once as its screen mounts. */
export const useYtListHead = (screen: YtListScreen, id: string): YtListHead | undefined => {
  const [head] = useState(() =>
    opening?.screen === screen && opening.id === id ? opening.head : undefined,
  );
  return head;
};

/**
 * Opens the YouTube Music artist page [browseId] (`UC…`), for an artist the
 * Library doesn't have, on the Library stack. [name] and [cover], when the
 * opener drew them, head the page until the artist's page has been read.
 */
export const openYtArtist = (browseId: string, name?: string, cover?: string | null): void => {
  openingArtist(browseId, cover);
  const query = name === undefined || name === "" ? "" : `?name=${encodeURIComponent(name)}`;
  router.push(`/library/yt-artist/${encodeURIComponent(browseId)}${query}` as Href);
};

/** The cover the opener drew for the artist page [browseId], read once as it mounts. */
export const useOpenedArtistCover = (browseId: string | null): string | null => {
  const [cover] = useState(() => (browseId === null ? null : openedArtistCover(browseId)));
  return cover;
};

/** The YouTube Music artist page's id segment when it's opened by name, not by browse id. */
export const YT_ARTIST_BY_NAME = "by-name";

/**
 * Opens the YouTube Music artist page of the artist named [name], for an
 * artist the Library doesn't have whose browse id isn't known (a streamed
 * song's): the page finds them with an Artists search, as the Library artist
 * page does (Core's `pickYtArtist`).
 */
export const openYtArtistNamed = (name: string, offline = false): void =>
  router.push(
    `/library/yt-artist/${YT_ARTIST_BY_NAME}?name=${encodeURIComponent(name)}${offline ? "&offline=1" : ""}` as Href,
  );

/**
 * Opens the Songs screen of the YouTube Music artist page [id] (its route's
 * id: a browse id, or `by-name`), with the page's [name] and offline opening.
 */
export const openYtArtistSongs = (id: string, name: string | null, offline: boolean): void => {
  const query = [
    name === null || name === "" ? null : `name=${encodeURIComponent(name)}`,
    offline ? "offline=1" : null,
  ].filter((part) => part !== null);
  router.push(
    `/library/yt-artist/${encodeURIComponent(id)}/songs${query.length === 0 ? "" : `?${query.join("&")}`}` as Href,
  );
};

/**
 * The name of the YouTube Music artist page at [pathname] (its `name`
 * parameter, [params]: the name it was opened with), or null when it isn't
 * one, so a streamed song's artist link leaves it out (Core's
 * `streamedArtistLink`).
 */
export const ytArtistPageHere = (
  pathname: string,
  params: { readonly name?: string | string[] },
): string | null => {
  if (!pathname.startsWith("/library/yt-artist/")) return null;
  const name = Array.isArray(params.name) ? params.name[0] : params.name;
  return name === undefined || name === "" ? null : name;
};

/** Opens one of Home's saved mixes; Genre mixes now lead to Home. */
export const openDiscoverMix = (id: string): void =>
  router.push(discoverMixDestination(id) as Href);
