/**
 * Where a tap on an album or an artist leads (docs/spec.md, "One page per
 * kind"): the Library's page when the Library has it, else the YouTube Music
 * page. Every opener of an album or artist page asks this one decision.
 */

import { libraryArtistFinder, libraryReleaseFinder, type LibraryAlbumKey } from "./ytArtist.ts";

/** What the Library has, as the decision asks it: its album of a release, its artist of a name. */
export interface PageLibrary<Al, Ar> {
  /** The Library album a release is (`libraryReleaseFinder`), or null. */
  readonly album: (release: {
    readonly title: string;
    readonly artists: readonly string[];
  }) => Al | null;
  /** The Library artist a name is (`libraryArtistFinder`), or null. */
  readonly artist: (name: string) => Ar | null;
}

/**
 * The Library's [artists] and [albums] as the decision asks them, each lookup
 * built on its first question: build it once per Library and ask it often.
 */
export const pageLibrary = <
  Al extends LibraryAlbumKey,
  Ar extends { readonly id: number; readonly name: string },
>(
  artists: readonly Ar[],
  albums: readonly Al[],
): PageLibrary<Al, Ar> => {
  let artistNamed: ((name: string) => Ar | null) | null = null;
  let releaseOf: PageLibrary<Al, Ar>["album"] | null = null;
  const artist = (name: string): Ar | null => (artistNamed ??= libraryArtistFinder(artists))(name);
  return {
    artist,
    album: (release) => (releaseOf ??= libraryReleaseFinder(artist, albums))(release),
  };
};

/** A tap on an album or an artist, with what the tapped tile knows. */
export type PageTap =
  | {
      readonly kind: "album";
      readonly title: string;
      /** The artists the release credits. */
      readonly artists: readonly string[];
      /** Its YouTube Music page (`MPREb_…`), null when not known yet. */
      readonly browseId: string | null;
    }
  | {
      readonly kind: "artist";
      readonly name: string;
      /** Their YouTube Music page (`UC…`), null to find them by name. */
      readonly browseId: string | null;
    };

/** The page a tap opens. */
export type PageDestination<Al, Ar> =
  /** The Library album, integrated (YouTube Music's songs joined) when YT Music is on. */
  | { readonly kind: "album"; readonly album: Al; readonly integrated: boolean }
  /** The Library artist, integrated when YT Music is on. */
  | { readonly kind: "artist"; readonly artist: Ar; readonly integrated: boolean }
  /** The YouTube Music album page. */
  | { readonly kind: "yt-album"; readonly browseId: string }
  /** The YouTube Music artist page, by browse id, or found by [name] when it's null. */
  | { readonly kind: "yt-artist"; readonly name: string; readonly browseId: string | null };

export interface PageContext<Al, Ar> {
  /** What the Library has, or null before it's read (every tap then leads to YouTube Music). */
  readonly library: PageLibrary<Al, Ar> | null;
  /** Whether YT Music is on in Settings. */
  readonly enabled: boolean;
}

/**
 * Where [tap] leads: the Library's album or artist when the Library has it
 * (opened integrated with YT Music on), else the YouTube Music page. Undefined
 * when there's no page to open: YT Music is off, or an album's YouTube Music
 * page isn't known yet (the opener finds it, then asks again).
 */
export const pageDestination = <Al, Ar>(
  tap: PageTap,
  { library, enabled }: PageContext<Al, Ar>,
): PageDestination<Al, Ar> | undefined => {
  if (tap.kind === "album") {
    const album = library?.album(tap) ?? null;
    if (album !== null) return { kind: "album", album, integrated: enabled };
    return enabled && tap.browseId !== null
      ? { kind: "yt-album", browseId: tap.browseId }
      : undefined;
  }
  const artist = library?.artist(tap.name) ?? null;
  if (artist !== null) return { kind: "artist", artist, integrated: enabled };
  return enabled ? { kind: "yt-artist", name: tap.name, browseId: tap.browseId } : undefined;
};
