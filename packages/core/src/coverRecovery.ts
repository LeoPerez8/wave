import {
  coverPixels,
  coverVideoId,
  hasCoverVideoId,
  videoCoverUrl,
  sizedCoverUrls,
} from "./streamedCover.ts";
export interface CoverIdentity {
  title: string;
  artist: string;
  album?: string | null | undefined;
  videoId?: string | undefined;
  isMosaic?: boolean | undefined;
  isAlbum?: boolean | undefined;
}

export interface StoredCover {
  path: string;
  url: string;
  pixels: number;
}

export interface KnownArtwork {
  eligible: boolean;
  artworkUrl: string | null;
  videoId: string | null;
}

/** Lookup in order of specificity. An album match can cross editions. */
export function coverKeys(song: CoverIdentity, url: string | undefined) {
  const keys = new Set<string>();
  const video = song.videoId ?? coverVideoId(url);
  if (video) keys.add("v:" + video);
  if (url) keys.add("u:" + url);
  const identity = (kind: string, title: string) =>
    JSON.stringify([kind, title.trim().toLowerCase(), song.artist.trim().toLowerCase()]);
  if (song.title && song.artist && !song.isAlbum)
    keys.add(identity("song", song.title) + JSON.stringify(song.album ?? null));
  const album = song.isAlbum ? song.title : song.album;
  if (album && song.artist) keys.add(identity("album", album));

  return keys;
}

export function preferCover(cover: StoredCover, current: StoredCover | undefined) {
  return (
    !current ||
    current.pixels < cover.pixels ||
    (current.pixels === cover.pixels &&
      coverVideoId(current.url) !== null &&
      !coverVideoId(cover.url))
  );
}

export function savedArtwork(
  song: CoverIdentity,
  url: string | undefined,
  pixels: number,
  saved: readonly (StoredCover | undefined)[],
  allowed: boolean,
) {
  // A different edition may fill a gap but must never displace an explicit cover.
  const fallback = saved.find(Boolean);
  const explicit = url && !coverVideoId(url);
  const stored = explicit ? saved.find((entry) => entry?.url === url) : fallback;

  const video = song.videoId ?? coverVideoId(url);
  const enough =
    stored && stored.pixels >= (coverCandidates(stored.url, pixels)[0]?.size ?? pixels);
  const local = !allowed ? (stored ?? fallback) : enough ? stored : undefined;
  const skip = !song.title && !video && !song.isMosaic && !stored;
  return { stored, fallback, answer: local?.path ?? (skip ? url : undefined) };
}

export function coverSource(
  song: CoverIdentity,
  url: string | undefined,
  stored: StoredCover | undefined,
  known: KnownArtwork,
) {
  const id = known.videoId ?? song.videoId ?? coverVideoId(url);
  const thumbnail = hasCoverVideoId(id) ? videoCoverUrl(id) : undefined;
  const source =
    stored?.url ??
    (coverVideoId(url) ? (known.artworkUrl ?? url) : (url ?? known.artworkUrl)) ??
    thumbnail;
  const search = !source && !!song.artist.trim() && !!song.title.trim() && !song.isAlbum;
  return { source, search };
}

/** Quality belongs to the loaded image, including successful fallback addresses. */
export const coverCandidates = (source: string, pixels: number) =>
  sizedCoverUrls(source, pixels).map((address) => ({
    address,
    size: coverPixels(address, pixels),
  }));
