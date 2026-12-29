/**
 * YT Music's answers to the queries Search asked this session, so asking one
 * again (typing it back, reopening Search) draws its results in the first
 * frame with no request (docs/spec.md › Fluidity, online screens). Only whole
 * answers are kept: a failed search is asked again.
 */
import {
  knownPages,
  type YtArtistAlbum,
  type YtArtistCandidate,
  type YtCommunityPlaylist,
} from "@wave/core";

import type { NativeYtSong } from "@/native/waveYtMusic";

export interface KeptYtSearch {
  readonly songs: readonly NativeYtSong[];
  readonly artists: readonly YtArtistCandidate[];
  readonly albums: readonly YtArtistAlbum[];
  readonly videos: readonly NativeYtSong[] | undefined;
  /** The page of the single Core read for a song the songs lack (`ytSearchSingleToRead`). */
  readonly single?: readonly NativeYtSong[] | undefined;
  readonly playlists: readonly YtCommunityPlaylist[];
}

/** A few result pages each; queries typed back and forth during a visit. */
const SEARCHES = knownPages<KeptYtSearch>(24);

type SearchKind = "all" | "artistsAlbums" | "songs";

/** Only the Artists endpoint is shared by DJ and a full Search. */
const searchKey = (query: string, kind: SearchKind): string => `${kind}:${query}`;

export const keptYtSearch = (query: string, kind: SearchKind): KeptYtSearch | undefined => {
  const exact = SEARCHES.get(searchKey(query, kind));
  if (kind !== "artistsAlbums" || exact?.artists.length) return exact;
  const artists = SEARCHES.get(searchKey(query, "all"))?.artists;
  return artists?.length
    ? { artists, songs: [], albums: [], playlists: [], videos: undefined }
    : exact;
};

export const keepYtSearch = (query: string, kind: SearchKind, answer: KeptYtSearch): void =>
  SEARCHES.set(searchKey(query, kind), answer);
