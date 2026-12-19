import type { VideoAlbumCovers } from "@wave/core";

/** What a lookup of videos' album covers reads and keeps, and when it may ask the network. */
export interface VideoAlbumCoverDeps {
  /** The album covers kept so far. */
  readonly kept: () => VideoAlbumCovers;
  /** Keeps [videoId]'s album cover: null when it has none. */
  readonly keep: (videoId: string, cover: string | null) => void;
  /**
   * Whether a lookup may run now: YT Music on, the screen settled and Android
   * online. Checked as each lookup starts and again before it reads the album.
   */
  readonly allowed: () => boolean;
  /** Resolves when the next lookup may start: a free turn on a settled screen. */
  readonly turn: () => Promise<void>;
  /** The album YT Music files [videoId] under (its watch page), null when none. */
  readonly albumOf: (videoId: string) => Promise<string | null>;
  /** Album [albumId]'s square cover, null when it has none. */
  readonly albumCover: (albumId: string) => Promise<string | null>;
}

/**
 * At most this many videos wait for their lookup: about a screen's covers. Past
 * it the oldest asked, a row scrolled past, is given up, so a long list
 * flicked through asks only for what it stops on.
 */
export const VIDEO_ALBUM_COVERS_WAITING = 24;

/**
 * Looks up videos' album covers one at a time, the newest asked first, each
 * once a launch: [ask] queues a video that isn't kept, waiting or asked about
 * yet. A lookup that isn't allowed when its turn comes, or one given up while
 * it waited, keeps nothing and may be asked again; one whose read fails is
 * asked again next launch. A video without an album is kept as having none.
 */
export const videoAlbumCoverLookups = (deps: VideoAlbumCoverDeps) => {
  /**
   * Videos waiting, or whose read failed this launch: neither is asked again.
   * A cover found leaves it, as the kept covers answer for it from then on.
   */
  const asked = new Set<string>();
  /** Videos waiting for their lookup, oldest first. */
  const waiting: string[] = [];
  let looking: Promise<void> | null = null;

  const lookUp = async (videoId: string): Promise<void> => {
    if (!deps.allowed()) {
      asked.delete(videoId);
      return;
    }
    try {
      const albumId = await deps.albumOf(videoId);
      if (albumId !== null && !deps.allowed()) {
        asked.delete(videoId);
        return;
      }
      deps.keep(videoId, albumId === null ? null : await deps.albumCover(albumId));
      asked.delete(videoId);
    } catch {
      // Offline, YT Music off or a page it couldn't read: asked again next launch.
    }
  };

  const lookUpWaiting = async (): Promise<void> => {
    while (waiting.length > 0) {
      await deps.turn();
      const videoId = waiting.pop();
      if (videoId !== undefined) await lookUp(videoId);
    }
    looking = null;
  };

  return {
    /** Queues [videoId]'s lookup unless its cover is kept or it was asked about. */
    ask: (videoId: string): void => {
      if (asked.has(videoId) || deps.kept().has(videoId)) return;
      asked.add(videoId);
      waiting.push(videoId);
      const givenUp = waiting.length > VIDEO_ALBUM_COVERS_WAITING ? waiting.shift() : undefined;
      if (givenUp !== undefined) asked.delete(givenUp);
      looking ??= lookUpWaiting();
    },
    /** Resolves once every queued lookup has ended. */
    idle: (): Promise<void> => looking ?? Promise.resolve(),
  };
};
