import { coverVideoId, sizedCoverUrls, videoCoverUrl } from "@wave/core";

export interface CoverIdentity {
  title: string;
  artist: string;
  album?: string | null | undefined;
  videoId?: string | undefined;
  isAlbum?: boolean | undefined;
}

export interface StoredCover {
  path: string;
  url: string;
  pixels: number;
}

interface Ports {
  allowed(): boolean;
  read(key: string): Promise<StoredCover | undefined>;
  save(key: string, value: StoredCover): Promise<void>;
  find(
    identity: CoverIdentity,
    url: string | undefined,
  ): Promise<{
    eligible: boolean;
    artworkUrl: string | null;
    videoId: string | null;
  }>;
  search(identity: CoverIdentity): Promise<string | undefined>;
  cache(url: string): Promise<string>;
}

export const coverRecovery = (ports: Ports) => {
  // Different screens request the same record at different sizes. Serialize only the
  // read/compare/write step so a slow thumbnail cannot undo a completed upgrade.
  let writes = Promise.resolve();
  const keep = (keys: Set<string>, cover: StoredCover) => {
    const done = writes.then(async () => {
      await Promise.all(
        Array.from(keys, async (key) => {
          const current = await ports.read(key);
          if (
            !current ||
            current.pixels < cover.pixels ||
            (current.pixels === cover.pixels &&
              coverVideoId(current.url) &&
              !coverVideoId(cover.url))
          ) {
            await ports.save(key, cover);
          }
        }),
      );
    });
    writes = done.catch(() => {});
    return done;
  };
  return async (
    url: string | undefined,
    song: CoverIdentity,
    pixels: number,
  ): Promise<string | undefined> => {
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
    const saved = await Promise.all(Array.from(keys, ports.read));
    // A different edition may fill a gap but must never displace an explicit cover.
    const fallback = saved.find(Boolean);
    const explicit = url && !coverVideoId(url);
    const stored = explicit ? saved.find((entry) => entry?.url === url) : fallback;
    if (!ports.allowed() && (stored || fallback)) return (stored ?? fallback)?.path;
    if (stored && stored.pixels >= pixels) return stored.path;
    if (!song.title && !video && !stored) return url;
    const known = await ports.find(song, url);
    const id = known.videoId ?? video;
    const thumbnail = id && /^[\w-]+$/.test(id) ? videoCoverUrl(id) : undefined;
    let source =
      stored?.url ??
      (coverVideoId(url) ? (known.artworkUrl ?? url) : (url ?? known.artworkUrl)) ??
      thumbnail;
    if (source && !/^https?:/i.test(source)) return source;
    if (!ports.allowed()) return stored?.path;
    if (!known.eligible) return source;
    if (!source && song.artist.trim() && song.title.trim() && !song.isAlbum) {
      source = await ports.search(song);
    }
    if (!source) return undefined;
    const remote = source;
    keys.add("u:" + remote);
    const addresses = sizedCoverUrls(source, pixels);
    for (const address of addresses) {
      if (!ports.allowed()) break;
      try {
        const path = await ports.cache(address);
        const size = address === addresses[0] ? pixels : 0;
        if (stored && stored.pixels > size) return stored.path;
        await keep(keys, { path, url: remote, pixels: size });
        return path;
      } catch {
        // A video's larger thumbnail is not always available.
      }
    }
    return fallback?.path ?? (ports.allowed() ? source : undefined);
  };
};
