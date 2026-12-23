/**
 * Where a song menu's Go to Album and Go to Artist lead, said before the tap (docs/spec.md,
 * story 20; #2377): the destination on a second line under the entry's label, and a square
 * cover or a round portrait in place of the icon. The menu opens with what memory has: an image
 * that isn't there keeps the icon, and a name it can't tell leaves the row on one line.
 */

import type { ArtistLink } from "./itemActions.ts";
import type { StreamedArtistLink } from "./streamedArtist.ts";

/** What the song itself says, as its row has it: [I] is an image the app can draw. */
export interface GoToSong<I> {
  /** The album it's on, as its tags (or YouTube Music) name it. */
  readonly album?: string | null | undefined;
  /** The credit as written ("Ariana Grande, Doja Cat"). */
  readonly credit?: string | null | undefined;
  /** The Library artists it credits, primary first. */
  readonly artistIds?: readonly number[] | undefined;
  /** Its cover, when in memory: its album's, as its row draws it. */
  readonly cover?: I | null | undefined;
}

/** What memory holds of the Library albums and artists a Go to entry opens, undefined when it can't say. */
export interface GoToLookups<I> {
  readonly album: (id: number) => { readonly title: string; readonly cover: I | null } | undefined;
  readonly artist: (
    id: number,
  ) => { readonly name: string; readonly portrait: I | null } | undefined;
}

/** A Go to entry's second line and thumbnail; a null [thumb] keeps the entry's icon. */
export interface GoToDestination<I> {
  readonly line: string | null;
  readonly thumb: { readonly kind: "cover" | "portrait"; readonly image: I } | null;
}

/** Where Go to Artist leads for a streamed song, its artists matched to the Library's. */
type StreamedLibraryArtistLink = StreamedArtistLink<{ readonly id: number; readonly name: string }>;

/** Where Go to Artist leads, for a Library song or a streamed one. */
type AnyArtistLink = ArtistLink | StreamedLibraryArtistLink;

/** A menu entry, as the song menus (`itemActions`, `ytSongMenu`) plan them. */
export type GoToEntry =
  | { readonly action: string }
  | { readonly action: "goToAlbum"; readonly albumId: number }
  /** A YT Music album, by its browse id, which never shows: the song says its name. */
  | { readonly action: "goToAlbum"; readonly album: string }
  | { readonly action: "goToArtist"; readonly artists: AnyArtistLink }
  | { readonly action: "goToArtist"; readonly streamedArtists: StreamedLibraryArtistLink };

const named = (text: string | null | undefined): string | null => {
  const trimmed = text?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
};

const shown = <I>(kind: "cover" | "portrait", image: I | null | undefined) =>
  image === null || image === undefined ? null : { kind, image };

const albumDestination = <I>(
  entry: { readonly albumId: number } | { readonly album: string },
  song: GoToSong<I>,
  { album }: GoToLookups<I>,
): GoToDestination<I> => {
  const row = "albumId" in entry ? album(entry.albumId) : undefined;
  return { line: named(row?.title ?? song.album), thumb: shown("cover", row?.cover ?? song.cover) };
};

const artistDestination = <I>(
  link: AnyArtistLink,
  song: GoToSong<I>,
  { artist }: GoToLookups<I>,
): GoToDestination<I> | undefined => {
  switch (link.kind) {
    case "here":
      return undefined;
    // Several artists lead to the picker: the credit names them all, and no one portrait does.
    case "choose":
      return { line: named(song.credit), thumb: null };
    case "open": {
      if ("artistId" in link) {
        const row = artist(link.artistId);
        const ids = song.artistIds ?? [];
        // Not in memory: the credit names them only when it credits no one else.
        const credit = ids.length === 1 && ids[0] === link.artistId ? song.credit : null;
        return { line: named(row?.name ?? credit), thumb: shown("portrait", row?.portrait) };
      }
      const { target } = link;
      if (target.kind !== "library") return { line: named(target.name), thumb: null };
      return {
        line: named(target.artist.name),
        thumb: shown("portrait", artist(target.artist.id)?.portrait),
      };
    }
  }
};

/**
 * Where [entry] leads, for the song menu to say under its label: the album's title and cover
 * for Go to Album, the artist's name and portrait for Go to Artist, or the song's [credit] and
 * the icon when several artists lead to the picker. Undefined for any other entry, or a link
 * to the page you're on.
 */
export const goToDestination = <I>(
  entry: GoToEntry,
  song: GoToSong<I>,
  lookups: GoToLookups<I>,
): GoToDestination<I> | undefined => {
  if (entry.action === "goToAlbum") {
    if ("albumId" in entry || "album" in entry) return albumDestination(entry, song, lookups);
    return undefined;
  }
  if (entry.action !== "goToArtist") return undefined;
  if ("streamedArtists" in entry) return artistDestination(entry.streamedArtists, song, lookups);
  if ("artists" in entry) return artistDestination(entry.artists, song, lookups);
  return undefined;
};
