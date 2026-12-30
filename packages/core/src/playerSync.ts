/**
 * Keeping the native player's item list in step with the queue.
 *
 * The player holds media items identified by queue entry keys. Instead of
 * reloading the whole list on every queue change (which would interrupt the
 * playing item), the plan edits the list around it: the playing item is never
 * removed, so it keeps playing and the next item stays gapless.
 */

import type { PendingStart, QueueState } from "./queue.ts";

/** What the native player holds: entry keys in order and the key it is playing. */
export interface PlayerList {
  readonly keys: readonly string[];
  readonly currentKey: string | null;
}

/**
 * The keys whose entries play another track in [after] than in [before]: an item the player holds
 * under one of them still plays the old track.
 */
export const swappedKeys = (before: QueueState, after: QueueState): string[] => {
  const tracks = new Map(before.entries.map((entry) => [entry.key, entry.trackId]));
  return after.entries.flatMap(({ key, trackId }) => {
    const was = tracks.get(key);
    return was === undefined || was === trackId ? [] : [key];
  });
};

/**
 * Whether the playing entry only changed the file it plays from (a deleted file's stream, a stream's
 * download): it has a new key, in the same place of the same queue.
 */
export const playsOnInPlace = (before: QueueState, after: QueueState): boolean =>
  before.context === after.context &&
  before.index === after.index &&
  before.index >= 0 &&
  before.entries.length === after.entries.length &&
  before.entries.every(({ key }, at) => (key === after.entries[at]!.key) !== (at === before.index));

/**
 * [player] with the items of the [outdated] keys held under names no entry has, so the plan takes
 * them out and loads their entries again, in place.
 */
export const withOutdated = (player: PlayerList, outdated: ReadonlySet<string>): PlayerList => {
  if (outdated.size === 0) return player;
  const held = (key: string) => (outdated.has(key) ? `outdated:${key}` : key);
  return {
    keys: player.keys.map(held),
    currentKey: player.currentKey === null ? null : held(player.currentKey),
  };
};

/** The queue as the player should hold it. */
export interface QueueList {
  readonly keys: readonly string[];
  readonly index: number;
}

export type SyncStep =
  /** Empty the player. */
  | { readonly type: "clear" }
  /**
   * Load a new list and start at `index` (the playing item changes), at
   * `positionMs` into it when the queue has a start pending for it, else at its start.
   */
  | {
      readonly type: "replace";
      readonly keys: readonly string[];
      readonly index: number;
      readonly positionMs?: number;
    }
  /**
   * Move to the already-loaded item with this key. `index` is where the player
   * holds it, so the player can go straight there; it checks the key first.
   * At `positionMs` into it when the queue has a start pending for it.
   */
  | {
      readonly type: "seek";
      readonly key: string;
      readonly index: number;
      readonly positionMs?: number;
    }
  /** Remove `removeCount` items at `at`, then insert `insertKeys` there. */
  | {
      readonly type: "edit";
      readonly at: number;
      readonly removeCount: number;
      readonly insertKeys: readonly string[];
    };

/** The single edit turning `from` into `to`, after trimming what they share at both ends. */
const diff = (from: readonly string[], to: readonly string[], offset: number): SyncStep | null => {
  let prefix = 0;
  while (prefix < from.length && prefix < to.length && from[prefix] === to[prefix]) prefix += 1;
  if (prefix === from.length && prefix === to.length) return null;
  let suffix = 0;
  const room = Math.min(from.length, to.length) - prefix;
  while (suffix < room && from[from.length - 1 - suffix] === to[to.length - 1 - suffix]) {
    suffix += 1;
  }
  return {
    type: "edit",
    at: offset + prefix,
    removeCount: from.length - prefix - suffix,
    insertKeys: to.slice(prefix, to.length - suffix),
  };
};

/**
 * The steps that make the player hold the queue. Edits after the playing item
 * come before edits ahead of it, so each step's indices are valid when applied
 * in order. [start], the queue's pending start (`QueueState.pendingStart`),
 * goes with the step that loads the playing item, when it is that item's.
 */
export const planPlayerSync = (
  player: PlayerList,
  queue: QueueList,
  start: PendingStart | null = null,
): SyncStep[] => {
  const currentKey = queue.keys[queue.index];
  if (currentKey === undefined) return player.keys.length > 0 ? [{ type: "clear" }] : [];
  const at = start !== null && start.key === currentKey ? { positionMs: start.positionMs } : {};
  const anchor = player.keys.indexOf(currentKey);
  if (anchor < 0) return [{ type: "replace", keys: [...queue.keys], index: queue.index, ...at }];
  const steps: SyncStep[] = [];
  // A start pending for the item it holds moves the player there, even onto the item it's on.
  if (player.currentKey !== currentKey || "positionMs" in at)
    steps.push({ type: "seek", key: currentKey, index: anchor, ...at });
  const after = diff(player.keys.slice(anchor + 1), queue.keys.slice(queue.index + 1), anchor + 1);
  if (after !== null) steps.push(after);
  const before = diff(player.keys.slice(0, anchor), queue.keys.slice(0, queue.index), 0);
  if (before !== null) steps.push(before);
  return steps;
};

/**
 * The keys the steps put into the player that it doesn't hold yet: the items
 * the app has to send along. A skip or a removal needs none, and the player's
 * list is only looked through when a step inserts something.
 */
export const keysToLoad = (player: PlayerList, steps: readonly SyncStep[]): string[] => {
  const inserted: string[] = [];
  for (const step of steps) {
    if (step.type === "replace") inserted.push(...step.keys);
    else if (step.type === "edit") inserted.push(...step.insertKeys);
  }
  if (inserted.length === 0) return [];
  const loaded = new Set(player.keys);
  return inserted.filter((key) => !loaded.has(key));
};

/** What the player holds after the steps; the app's mirror of the native list. */
export const applyPlayerSync = (player: PlayerList, steps: readonly SyncStep[]): PlayerList =>
  steps.reduce<PlayerList>((state, step) => {
    switch (step.type) {
      case "clear":
        return { keys: [], currentKey: null };
      case "replace":
        return { keys: step.keys, currentKey: step.keys[step.index] ?? null };
      case "seek":
        return { ...state, currentKey: step.key };
      case "edit": {
        const keys = [...state.keys];
        keys.splice(step.at, step.removeCount, ...step.insertKeys);
        return { ...state, keys };
      }
    }
  }, player);

/**
 * [state] once the player holds [player]: a pending start whose entry the
 * player is on was applied with the step that loaded it, so it goes. Unchanged
 * (the same state) while the player isn't on that entry yet.
 */
export const startApplied = (state: QueueState, player: PlayerList): QueueState => {
  if (state.pendingStart === undefined || state.pendingStart.key !== player.currentKey)
    return state;
  const { pendingStart: _applied, ...rest } = state;
  return rest;
};
