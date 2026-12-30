import { makeExternalStore } from "@wave/client/externalStore";
import type { FollowedArtist } from "@wave/core";

/**
 * Bumped when this phone saves a follow, an unfollow, a hidden release, a
 * notified show, or a dismissed follow suggestion or its Undo; the Wave
 * account sync follows it (`startSync`).
 */
export const followsSaved = makeExternalStore(0);

export const followSaved = (): void => followsSaved.update((n) => n + 1);

// A pull must invalidate a changed calendar without scheduling another sync.
let pulledChanges = 0;
let knownShows = new Map<string, number>();
export const calendarVersion = () => followsSaved.get() + pulledChanges;

const showArtists = (follows: readonly FollowedArtist[]) =>
  new Map(follows.filter((f) => f.level === "shows").map((f) => [f.key, f.followedAt]));

export const calendarChecked = (follows: readonly FollowedArtist[], version: number) => {
  if (calendarVersion() === version) knownShows = showArtists(follows);
};

export const pulledFollows = (follows: readonly FollowedArtist[]) => {
  const next = showArtists(follows);
  if (next.size !== knownShows.size || [...next].some(([key, at]) => knownShows.get(key) !== at))
    pulledChanges++;
  knownShows = next;
};
