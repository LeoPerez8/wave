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

const cachedCoverHash = (path: string | null) => path?.match(/\/([a-f0-9]{40})(?:[.]\w+)?$/)?.[1];

/** A file may have many aliases. Decide once for the whole group before dropping any. */
export function* expiredArtwork(
  now: number,
  modified: Readonly<Record<string, number>>,
  saved: ReadonlyMap<string, string>,
  keptKeys: ReadonlySet<string>,
  keptHashes: ReadonlySet<string>,
  queue: Iterable<string | null>,
) {
  const aliases = new Map<string, string[]>();
  const protectedHashes = new Set<string>();
  for (const path of queue) {
    const hash = cachedCoverHash(path);
    if (hash) protectedHashes.add(hash);
    yield;
  }
  for (const [key, path] of saved) {
    const hash = cachedCoverHash(path);
    if (!hash) throw new Error("Unknown saved artwork path");
    if (keptKeys.has(key)) protectedHashes.add(hash);
    const list = aliases.get(hash) ?? [];
    list.push(key);
    aliases.set(hash, list);
    yield;
  }
  const covers: string[] = [];
  const keys: string[] = [];
  for (const hash in modified) {
    yield;
    const at = modified[hash]!;
    const links = aliases.get(hash);
    if (
      keptHashes.has(hash) ||
      protectedHashes.has(hash) ||
      !(at > 0 && now - at >= (links ? 30 : 7) * 86400000)
    )
      continue;
    covers.push(hash);
    if (links)
      for (const key of links) {
        keys.push(key);
        yield;
      }
  }
  return { covers, keys };
}
