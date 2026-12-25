/**
 * Writes one app log line for each song a Magic Queue plays, once its play
 * ends (docs/spec.md, App log, Magic Queue plays; Core's `magicPlayLine`).
 */
import {
  magicDiscovery,
  magicPlay,
  magicPlayLine,
  magicRecommendation,
  magicTurnedDownLine,
  type DislikedSongs,
  type LogLevel,
  type MagicDiscovery,
  type MagicPlay,
  type MagicPlayFacts,
  type MagicSession,
  type PlayEnd,
  type PlayEvent,
} from "@wave/core";

/** A play under way that will write a line. */
interface FollowedPlay {
  readonly magic: MagicPlay;
  /** Whether the listener had no counted play of the song before it; null when that couldn't be read. */
  readonly isNew: Promise<boolean | null>;
  /** Null when there's none, or it couldn't be read: the line does without. */
  readonly artist: Promise<NonNullable<MagicPlayFacts["artist"]> | null>;
}

/** During a crossfade two plays are under way at once. */
const identity = (play: PlayEvent): string => `${play.trackId}:${play.startedAt}`;

/**
 * [session] is the Magic Queue under way, and [playedBefore] whether a play's
 * song had a counted play that started before it, read off the tap path:
 * neither listener waits for it, and it answers the same however late it's read.
 * So does [artistPlayedBefore], for the song's first artist. [disliked] is the
 * songs disliked now, and [discovered] hears of each song the listener first
 * heard to the end here.
 */
export const createMagicPlayLog = ({
  session,
  playedBefore,
  artistPlayedBefore,
  disliked,
  discovered,
  log,
}: {
  readonly session: () => MagicSession | null;
  readonly playedBefore: (play: PlayEvent) => Promise<boolean>;
  readonly artistPlayedBefore: (
    play: PlayEvent,
  ) => Promise<{ readonly key: string; readonly played: boolean } | null>;
  readonly disliked: () => DislikedSongs;
  readonly discovered: (found: MagicDiscovery) => void;
  readonly log: (level: LogLevel, message: string) => void;
}) => {
  const plays = new Map<string, FollowedPlay | null>();

  const follow = (play: PlayEvent): FollowedPlay | null => {
    const active = session();
    const magic = active === null ? null : magicPlay(active, play);
    if (magic === null) return null;
    return {
      magic,
      isNew: playedBefore(play).then(
        (played) => !played,
        () => null,
      ),
      artist: artistPlayedBefore(play).then(
        (artist) => (artist === null ? null : { key: artist.key, isNew: !artist.played }),
        () => null,
      ),
    };
  };

  return {
    /** The queue a play belongs to is the one it starts in: its end may come after a new one began. */
    started: (play: PlayEvent): void => {
      plays.set(identity(play), follow(play));
    },
    ended: (end: PlayEnd): void => {
      const key = identity(end.play);
      // A play the player kept going while JS restarted never started here.
      const followed = plays.has(key) ? plays.get(key) : follow(end.play);
      plays.delete(key);
      if (followed == null) return;
      const isDisliked = disliked().has(end.play.trackId);
      void Promise.all([followed.isNew, followed.artist]).then(([isNew, artist]) => {
        if (isNew === null) {
          log("warn", "Magic Queue play not logged: its earlier plays couldn't be read");
          return;
        }
        log("info", magicPlayLine(followed.magic, isNew, end, { artist, disliked: isDisliked }));
        const found = magicDiscovery(followed.magic, isNew, end.play);
        if (found !== null) discovered(found);
      });
    },
    /** The recommendations [trackIds] left [from]'s Up Next before they played. */
    turnedDown: (from: MagicSession, trackIds: readonly string[]): void => {
      for (const trackId of trackIds) {
        const magic = magicRecommendation(from, trackId);
        if (magic === null) continue;
        log("info", magicTurnedDownLine(magic, disliked().has(trackId) ? "disliked" : "removed"));
      }
    },
  };
};
