import { currentLocalisation } from "@/localisation/localisation";
import { useFocusEffect } from "expo-router";
import { useSightedStore } from "@/lib/screenSight";
import { followArtistKey, type FollowedArtist, type FollowLevel } from "@wave/core";
import * as Effect from "effect/Effect";
import { useCallback, useEffect } from "react";
import { makeExternalStore } from "@wave/client/externalStore";
import { showError } from "@/overlay/alert";
import { offerUndo } from "@/overlay/undoToast";
import { LibraryStore } from "./LibraryStore";
import { pulledFollows } from "./followsSaved";

import { appRuntime } from "./runtime";
import type { FollowTarget } from "@wave/client/db/follows";

/** How many artists are followed: undefined until counted once. */
const count = makeExternalStore<number | undefined>(undefined);
const list = makeExternalStore<readonly FollowedArtist[]>([]);
/** Whether the list has been read once: until then an empty list means nothing yet. */
const listRead = makeExternalStore(false);
const artists = new Map<string, ReturnType<typeof makeExternalStore<FollowedArtist | null>>>();
const run = <A>(read: (store: LibraryStore["Service"]) => Effect.Effect<A, unknown>) =>
  appRuntime.runPromise(Effect.flatMap(LibraryStore, read));
const failed = (error: unknown) =>
  showError(currentLocalisation().strings.library.couldntReadFollows, error);
const artistStore = (name: string) => {
  const key = followArtistKey(name);
  let store = artists.get(key);
  if (store === undefined) {
    store = makeExternalStore<FollowedArtist | null>(null);
    artists.set(key, store);
  }
  return store;
};
export const useFollow = (name: string): FollowedArtist | null => {
  const store = artistStore(name);
  useEffect(() => {
    if (name === "") return;
    let current = true;
    void run((s) => s.getFollow(name)).then((value) => {
      if (current) store.set(value);
    }, failed);
    return () => {
      current = false;
    };
  }, [name, store]);
  return useSightedStore(store.subscribe, store.get);
};
/** COUNT(*), without loading follows; undefined until it answers. */
export const useFollowCountRead = (): number | undefined => {
  useEffect(() => {
    void run((s) => s.countFollows).then(count.set, failed);
  }, []);
  return useSightedStore(count.subscribe, count.get);
};
/** Settings' count of followed artists, 0 until it answers. */
export const useFollowCount = (): number => useFollowCountRead() ?? 0;
export const useFollows = (): readonly FollowedArtist[] => {
  useFocusEffect(
    useCallback(() => {
      let current = true;
      void run((s) => s.listFollows).then((value) => {
        if (!current) return;
        list.set(value);
        listRead.set(true);
      }, failed);
      return () => {
        current = false;
      };
    }, []),
  );
  return useSightedStore(list.subscribe, list.get);
};
/** Whether `useFollows` has read the follows once, so its list can be trusted to be complete. */
export const useFollowsRead = (): boolean => useSightedStore(listRead.subscribe, listRead.get);
/** Resolves after the database write; only this artist's subscribers change state. */
export const setArtistFollow = async (
  target: FollowTarget,
  level: FollowLevel | null,
): Promise<void> => {
  const value = await run((s) =>
    Effect.gen(function* () {
      if (level === null) yield* s.unfollow(target.name);
      else yield* s.setFollow(target, level);
      return yield* s.getFollow(target.name);
    }),
  );
  await followChanged(target.name, value);
};
/**
 * Unfollows [follow] at once, then says [text] on a toast whose Undo brings the follow back
 * unless a newer one replaced it.
 */
export const unfollowWithUndo = async (follow: FollowedArtist, text: string): Promise<void> => {
  const { library } = currentLocalisation().strings;
  let unfollowedAt: number | null;
  try {
    unfollowedAt = await run((s) => s.unfollow(follow.name));
    await followChanged(follow.name, null);
  } catch (error) {
    void showError(library.couldntUnfollow, error);
    return;
  }
  // Unfollowed already, on another phone: there is nothing to bring back.
  if (unfollowedAt === null) return;
  const at = unfollowedAt;
  void offerUndo(text, () => restoreArtistFollow(follow, at), library.couldntFollow);
};
/**
 * Undo after an unfollow: the same follow comes back, at its level and date,
 * unless the artist was followed again since; the stores show what's saved.
 */
const restoreArtistFollow = async (follow: FollowedArtist, unfollowedAt: number): Promise<void> => {
  const value = await run((s) =>
    Effect.gen(function* () {
      yield* s.restoreFollow(follow, unfollowedAt);
      return yield* s.getFollow(follow.name);
    }),
  );
  await followChanged(follow.name, value);
};
const followChanged = async (name: string, value: FollowedArtist | null): Promise<void> => {
  artistStore(name).set(value);
  count.set(await run((s) => s.countFollows));
  if (list.listenerCount() > 0) list.set(await run((s) => s.listFollows));
};
/**
 * Reads follows again after the Wave account changed them (another phone
 * followed, unfollowed or changed a level): the count, the list while it's
 * shown, and every artist page's follow.
 */
export const reloadFollows = async (): Promise<void> => {
  const follows = await run((s) => s.listFollows);
  pulledFollows(follows);
  const byKey = new Map(follows.map((follow) => [follow.key, follow]));
  for (const [key, store] of artists) store.set(byKey.get(key) ?? null);
  count.set(follows.length);
  list.set(follows);
  listRead.set(true);
};
