/**
 * Writes one app log line for each song a Magic Queue plays, once its play
 * ends (docs/spec.md, App log, Magic Queue plays; Core's `magicPlayLine`).
 */
import {
  magicArtistNumber,
  magicChosenPlay,
  magicDiscovery,
  magicPlay,
  magicPlayLine,
  magicPlayTags,
  magicRecommendation,
  magicTurnedDownLine,
  type DislikedSongs,
  type LogLevel,
  type MagicDiscovery,
  type MagicPlay,
  type MagicPlayTags,
  type MagicTurnedDown,
  type MagicSession,
  type PlayEnd,
  type PlayEvent,
} from "@wave/core";

import type { LogStorage } from "./magicDiscoveries";

/** Where the session's tags are kept, so a restart doesn't make it two. They stay on this phone. */
const TAGS_KEY = "playback.magicPlayTags";

/** A play under way that will write a line. */
interface FollowedPlay {
  readonly magic: MagicPlay;
  readonly sessionId: string;
  /** Whether the listener had no counted play of the song before it; null when that couldn't be read. */
  readonly isNew: Promise<boolean | null>;
  /** Null when there's none, or it couldn't be read: the line does without. */
  readonly artist: Promise<{ readonly key: string; readonly played: boolean } | null>;
}

/** During a crossfade two plays are under way at once. */
const identity = (play: PlayEvent): string => `${play.trackId}:${play.startedAt}`;

/**
 * [session] is the Magic Queue under way, and [playedBefore] whether a play's
 * song had a counted play that started before it, read off the tap path:
 * neither listener waits for it, and it answers the same however late it's read.
 * So does [artistPlayedBefore], for the song's first artist. [disliked] is the
 * songs disliked now, [discovered] hears of each song the listener first heard
 * to the end here, and [chosen] of each play that opened a queue the listener
 * started from its song.
 */
export const createMagicPlayLog = ({
  session,
  playedBefore,
  artistPlayedBefore,
  disliked,
  discovered,
  chosen,
  storage,
  random,
  log,
}: {
  readonly session: () => MagicSession | null;
  readonly playedBefore: (play: PlayEvent) => Promise<boolean>;
  readonly artistPlayedBefore: (
    play: PlayEvent,
  ) => Promise<{ readonly key: string; readonly played: boolean } | null>;
  readonly disliked: () => DislikedSongs;
  readonly discovered: (found: MagicDiscovery) => void;
  readonly chosen: (startedAt: number) => void;
  readonly storage: LogStorage;
  readonly random: () => number;
  readonly log: (level: LogLevel, message: string) => void;
}) => {
  const plays = new Map<string, FollowedPlay | null>();

  const follow = (play: PlayEvent): FollowedPlay | null => {
    const active = session();
    const magic = active === null ? null : magicPlay(active, play);
    if (active === null || magic === null) return null;
    return {
      magic,
      sessionId: active.id,
      isNew: playedBefore(play).then(
        (played) => !played,
        () => null,
      ),
      artist: artistPlayedBefore(play).catch(() => null),
    };
  };

  /** The tags of the sessions this process heard: a play can end after another session began. */
  const tagged = new Map<string, MagicPlayTags>();
  const tagsOf = (sessionId: string): MagicPlayTags => {
    const known = tagged.get(sessionId);
    if (known !== undefined) return known;
    let kept: MagicPlayTags | null = null;
    try {
      const stored = storage.getItemSync(TAGS_KEY);
      kept = stored === null ? null : (JSON.parse(stored) as MagicPlayTags);
    } catch {
      // A new tag then: the session counts as two.
    }
    return magicPlayTags(kept, sessionId, random);
  };
  const keepTags = (tags: MagicPlayTags): void => {
    if (tagged.get(tags.session) === tags) return;
    tagged.set(tags.session, tags);
    try {
      storage.setItemSync(TAGS_KEY, JSON.stringify(tags));
    } catch {
      // They go on in memory.
    }
  };
  /** The session's tag and [artist]'s number in it, off the tap path as the line is written. */
  const factsOf = ({ sessionId }: FollowedPlay, artist: Awaited<FollowedPlay["artist"]>) => {
    const tags = tagsOf(sessionId);
    if (artist === null) {
      keepTags(tags);
      return { queue: tags.queue };
    }
    const numbered = magicArtistNumber(tags, artist.key);
    keepTags(numbered.tags);
    return { queue: tags.queue, artist: { number: numbered.number, isNew: !artist.played } };
  };

  return {
    /** The queue a play belongs to is the one it starts in: its end may come after a new one began. */
    started: (play: PlayEvent): void => {
      const followed = follow(play);
      plays.set(identity(play), followed);
      const active = session();
      if (followed !== null && active !== null && magicChosenPlay(active, play.trackId))
        chosen(play.startedAt);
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
        log(
          "info",
          magicPlayLine(followed.magic, isNew, end, {
            ...factsOf(followed, artist),
            disliked: isDisliked,
          }),
        );
        const found = magicDiscovery(followed.magic, isNew, end.play);
        if (found !== null) discovered(found);
      });
    },
    /** The listener turned down the recommendations [trackIds] of [from] before they played. */
    turnedDown: (from: MagicSession, trackIds: readonly string[], how: MagicTurnedDown): void => {
      for (const trackId of trackIds) {
        const magic = magicRecommendation(from, trackId);
        if (magic !== null) log("info", magicTurnedDownLine(magic, how));
      }
    },
  };
};
