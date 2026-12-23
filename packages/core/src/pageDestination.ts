/**
 * Where a tap on an album or an artist leads (docs/spec.md, "One page per
 * kind"): the Library's page when the Library has it, else the YouTube Music
 * page. Every opener of an album or artist page asks this one decision.
 */

import { artistPhotoName } from "./artistPhoto.ts";
import { VARIOUS_ARTISTS } from "./library.ts";
import { libraryArtistFinder, sameReleaseTitle, type LibraryAlbumKey } from "./ytArtist.ts";

const VARIOUS_ARTISTS_NAME = artistPhotoName(VARIOUS_ARTISTS);
const isVarious = (name: string): boolean => artistPhotoName(name) === VARIOUS_ARTISTS_NAME;

/** An album as a tap on it knows it. */
export interface TappedRelease {
  readonly title: string;
  /** The artists the release credits. */
  readonly artists: readonly string[];
  /** The Library album it was when it was kept: that one wins among the albums its names find. */
  readonly libraryId?: number | null;
  /** Its year and how many songs it has, when they're known. */
  readonly year?: number | null;
  readonly songCount?: number | null;
}

/** A Library album as a tap finds it. */
export interface PageAlbum extends LibraryAlbumKey {
  readonly id?: number;
  readonly year?: number | null;
  readonly trackCount?: number;
}

/**
 * Whether the Library's [album] can be [release], their titles and artist agreeing. A release
 * with under half the songs the Library has of the album is a single or EP named as it is.
 */
const canBe = (album: PageAlbum, { songCount }: TappedRelease): boolean =>
  songCount == null || album.trackCount === undefined || songCount * 2 >= album.trackCount;

/**
 * Whether the Library's compilation [album] is [release] of the same title. Various Artists tells
 * no namesakes apart, so another fact has to agree: the year, or the song count without one.
 */
const isCompilation = (album: PageAlbum, { year, songCount }: TappedRelease): boolean =>
  year != null && album.year != null
    ? year === album.year
    : songCount != null && songCount === album.trackCount;

/** What the Library has, as the decision asks it: its album of a release, its artist of a name. */
export interface PageLibrary<Al, Ar> {
  /** The Library album a release is, or null. */
  readonly album: (release: TappedRelease) => Al | null;
  /** The Library artist a name is (`libraryArtistFinder`), or null. */
  readonly artist: (name: string) => Ar | null;
}

/**
 * The Library's [artists] and [albums] as the decision asks them, each lookup
 * built on its first question: build it once per Library and ask it often. An
 * album is a release when an artist it credits is credited on both and they're
 * the same release (`sameReleaseTitle`, stricter than Search's and the artist
 * page's `libraryReleaseFinder`: a page that opens in another's place hides it).
 */
export const pageLibrary = <
  Al extends PageAlbum,
  Ar extends { readonly id: number; readonly name: string },
>(
  artists: readonly Ar[],
  albums: readonly Al[],
): PageLibrary<Al, Ar> => {
  let artistNamed: ((name: string) => Ar | null) | null = null;
  const artist = (name: string): Ar | null => (artistNamed ??= libraryArtistFinder(artists))(name);
  const album = (release: TappedRelease): Al | null => {
    const title = sameReleaseTitle(release.title);
    if (title === "") return null;
    for (const name of release.artists) {
      // Various Artists has no artist page, but its albums are the Library's compilations.
      const various = isVarious(name);
      const credited = various ? artists.find((known) => isVarious(known.name)) : artist(name);
      if (credited == null) continue;
      const named = albums.filter(
        (known) =>
          known.albumArtistIds.includes(credited.id) && sameReleaseTitle(known.title) === title,
      );
      const found =
        named.find((known) => release.libraryId != null && known.id === release.libraryId) ??
        named.find((known) => (various ? isCompilation(known, release) : canBe(known, release)));
      if (found !== undefined) return found;
    }
    return null;
  };
  return { artist, album };
};

/** A tap on an album or an artist, with what the tapped tile knows. */
export type PageTap =
  | (TappedRelease & {
      readonly kind: "album";
      /** Its YouTube Music page (`MPREb_…`), null when not known yet. */
      readonly browseId: string | null;
    })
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
  /** What the Library has, or null when it can't be read (every tap then leads to YouTube Music). */
  readonly library: PageLibrary<Al, Ar> | null;
  /** Whether YT Music is on in Settings: the Library's page opens integrated. */
  readonly enabled: boolean;
}

/**
 * Where [tap] leads: the Library's album or artist when the Library has it
 * (opened integrated with YT Music on), else the YouTube Music page, which says
 * so itself with YT Music off. Undefined when an album's YouTube Music page
 * isn't known yet (the opener finds it, then asks again).
 */
export const pageDestination = <Al, Ar>(
  tap: PageTap,
  { library, enabled }: PageContext<Al, Ar>,
): PageDestination<Al, Ar> | undefined => {
  if (tap.kind === "album") {
    const album = library?.album(tap) ?? null;
    if (album !== null) return { kind: "album", album, integrated: enabled };
    return tap.browseId === null ? undefined : { kind: "yt-album", browseId: tap.browseId };
  }
  const artist = library?.artist(tap.name) ?? null;
  if (artist !== null) return { kind: "artist", artist, integrated: enabled };
  return { kind: "yt-artist", name: tap.name, browseId: tap.browseId };
};
