import { parseTrackId, type StreamedAlbum } from "@wave/core";

import { queuedYtSong, type QueuedYtSong, type QueueTrack } from "./queueTracks.ts";

/** What finding the playing song's album reads, and when it may ask the network. */
export interface PlayingAlbumDeps {
  /** The playing song as the queue keeps it now, null when it keeps none. */
  readonly playing: () => QueueTrack | null;
  /** What the queue keeps of [trackId] now: undefined once it has left. */
  readonly queued: (trackId: string) => QueueTrack | undefined;
  /** What an earlier lookup of [videoId] answered, undefined when it must be asked. */
  readonly known: (videoId: string) => StreamedAlbum | undefined;
  /** Keeps what the lookup of [videoId] answered. */
  readonly keep: (videoId: string, album: StreamedAlbum) => void;
  readonly now: () => number;
  /** Whether a lookup may run now: YT Music on and Android online. */
  readonly allowed: () => boolean;
  /** Resolves when a lookup may start. */
  readonly turn: () => Promise<void>;
  /** The album YT Music files [videoId] under (its watch page), null when none. */
  readonly albumOf: (videoId: string) => Promise<string | null>;
  /** Album [albumId]'s title. */
  readonly titleOf: (albumId: string) => Promise<string>;
  /** The album of music video [song]'s original, null when none; rejects when it couldn't ask. */
  readonly originalAlbum: (song: QueuedYtSong) => Promise<string | null>;
  /** Puts [track], with its album, in what the queue knows. */
  readonly learn: (track: QueueTrack) => void;
}

/** Whether the queue has both the name and the page of [track]'s album. */
const albumKnown = (track: QueueTrack): boolean =>
  Boolean(track.album) && Boolean(track.ytSong?.albumId);

/**
 * Finds the album of a playing YT Music song that was queued without one: some lists it can be
 * played from (a playlist entry, a radio) don't name it, and others (History, favorites without a
 * file) name it without its page (#3293). The queue then keeps the name and
 * the browse id with the song, so Now Playing names the album and the song's menu opens it.
 * YouTube Music files a music video under no album: it shows its original's name, and the song
 * itself stays a video without one, so nothing takes it for the album's track.
 * Answers are kept, so a song isn't looked up every time it plays. A lookup that failed is
 * tried again once another song has played.
 */
export const playingAlbum = (deps: PlayingAlbumDeps) => {
  /** The last song looked up: a failure isn't asked again on every change of the queue. */
  let tried: string | null = null;
  /** Videos being looked up: a song gone back to meanwhile waits for the same answer. */
  const underWay = new Set<string>();
  let looking: Promise<void> = Promise.resolve();

  const learn = (track: QueueTrack, { albumId, title }: StreamedAlbum): void => {
    const song = queuedYtSong(track);
    // A song listed with its album's name keeps it, and only lacks the id.
    const name = track.album || title;
    if (song === null || name === null || (track.album && albumId === null)) return;
    deps.learn({
      ...track,
      album: name,
      ytSong: albumId === null ? song : { ...song, album: name, albumId },
    });
  };

  const find = async (song: QueuedYtSong): Promise<StreamedAlbum> => {
    const albumId = song.albumId ?? (await deps.albumOf(song.videoId));
    const title = albumId === null ? await deps.originalAlbum(song) : await deps.titleOf(albumId);
    return { albumId, title: title || null, at: deps.now() };
  };

  const lookUp = async (trackId: string, videoId: string): Promise<void> => {
    await deps.turn();
    const track = deps.queued(trackId);
    // Skipped past, or gone offline, while it waited: asked when it plays again.
    const song = track === undefined ? null : queuedYtSong(track);
    if (song === null || deps.playing()?.id !== trackId || !deps.allowed()) {
      if (tried === trackId) tried = null;
      return;
    }
    try {
      const album = await find(song);
      deps.keep(videoId, album);
      const now = deps.queued(trackId);
      if (now !== undefined && !albumKnown(now)) learn(now, album);
    } catch {
      // Offline, YT Music off or a page it couldn't read: `tried` holds it back for now.
    }
  };

  return {
    /** Looks up the playing song's album when the queue doesn't know it. */
    follow: (): void => {
      const track = deps.playing();
      if (track === null) return;
      if (track.id !== tried) tried = null;
      const ref = parseTrackId(track.id);
      if (ref?.kind !== "yt" || albumKnown(track)) return;
      const known = deps.known(ref.videoId);
      if (known !== undefined) {
        learn(track, known);
        return;
      }
      if (tried !== null || underWay.has(ref.videoId) || !deps.allowed()) return;
      tried = track.id;
      const { videoId } = ref;
      underWay.add(videoId);
      looking = lookUp(track.id, videoId).finally(() => underWay.delete(videoId));
    },
    /** Resolves once the last lookup has ended. */
    idle: (): Promise<void> => looking,
  };
};
