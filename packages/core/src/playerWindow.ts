/**
 * The window of the queue the native player holds. Every change to the
 * player's list costs work on the whole list on the main thread (the
 * controller, the player, the session and `MediaSession.setQueue`), so a long
 * queue stays whole in Core and JS, and the player holds the songs around the
 * playing one. The window moves after each song change (`planPlayerSync`).
 */

import type { QueueList } from "./playerSync.ts";
import { lapEntries, type QueueEntry, type QueueState, type RepeatMode } from "./queue.ts";
import { playerCanHold, playerQueueList, withHeldCurrent } from "./unsearchedPlaying.ts";

/** The most songs the player holds; a queue this short or shorter loads whole. */
const PLAYER_WINDOW_SIZE = 100;

/** How many songs the window keeps behind the playing one. */
const PLAYER_WINDOW_BEHIND = 30;

/** How many songs the window keeps after the playing one, which takes the last of its 100 places. */
const PLAYER_WINDOW_AHEAD = PLAYER_WINDOW_SIZE - PLAYER_WINDOW_BEHIND - 1;

/** Whether the queue holds more songs the player can hold (`playerCanHold`) than fit the window. */
const longerThanWindow = (state: QueueState, streamsOff: boolean): boolean => {
  if (state.entries.length <= PLAYER_WINDOW_SIZE) return false;
  const plays = playerCanHold(streamsOff);
  let count = 0;
  for (const entry of state.entries) if (plays(entry) && ++count > PLAYER_WINDOW_SIZE) return true;
  return false;
};

/**
 * The window around the playing song of a queue with Repeat All: past the
 * last song it goes on with the next lap's songs (the song the player goes on
 * to there opens that lap, as `playerMoved` expects), and before the first it
 * holds the last songs, where previous goes. No song is held twice.
 */
const wrappedWindow = (list: QueueList, state: QueueState): QueueList => {
  const taken = new Set([list.keys[list.index]!]);
  const held = new Set(list.keys);
  const lap = lapEntries(state)
    .map((entry) => entry.key)
    .filter((key) => held.has(key));
  const ahead: string[] = [];
  for (const key of [...list.keys.slice(list.index + 1), ...lap]) {
    if (ahead.length === PLAYER_WINDOW_AHEAD) break;
    if (taken.has(key)) continue;
    taken.add(key);
    ahead.push(key);
  }
  const behind: string[] = [];
  const size = list.keys.length;
  for (let back = 1; back < size && behind.length < PLAYER_WINDOW_BEHIND; back += 1) {
    const key = list.keys[(list.index - back + size) % size]!;
    if (taken.has(key)) continue;
    taken.add(key);
    behind.unshift(key);
  }
  return { keys: [...behind, list.keys[list.index]!, ...ahead], index: behind.length };
};

/**
 * The part of the queue the player should hold (`playerQueueList`, whose
 * songs it narrows to the window), or null while the playing song is being
 * searched and the player waits. [streamsOff]: YT Music is off.
 */
export const playerQueueWindow = (state: QueueState, streamsOff = false): QueueList | null => {
  // One extra playable entry proves the window is shorter than the queue.
  // When all 101 are playable, neither a lap nor filtering can change this slice.
  const start = state.index - PLAYER_WINDOW_BEHIND;
  const end = start + PLAYER_WINDOW_SIZE;
  if (start >= 0 && end < state.entries.length) {
    const plays = playerCanHold(streamsOff);
    let i = start;
    while (i <= end && plays(state.entries[i]!)) i++;
    if (i > end)
      return {
        keys: state.entries.slice(start, end).map((entry) => entry.key),
        index: PLAYER_WINDOW_BEHIND,
      };
  }
  const list = playerQueueList(state, streamsOff);
  if (list === null || list.index < 0 || !longerThanWindow(state, streamsOff)) return list;
  if (state.repeat === "all") return wrappedWindow(list, state);
  const from = Math.max(0, list.index - PLAYER_WINDOW_BEHIND);
  return {
    keys: list.keys.slice(from, list.index + PLAYER_WINDOW_AHEAD + 1),
    index: list.index - from,
  };
};

/**
 * The entries of [list] in its own order, so its index holds for them: a window
 * through a repeat-all lap isn't in the queue's order.
 */
export const playerListEntries = (state: QueueState, list: QueueList): QueueEntry[] => {
  const byKey = new Map(state.entries.map((entry) => [entry.key, entry]));
  return list.keys.flatMap((key) => {
    const entry = byKey.get(key);
    return entry === undefined ? [] : [entry];
  });
};

/**
 * The repeat mode the player itself should run. Repeat All on a queue longer
 * than the window stays off there, since the player would only repeat its
 * window; the window wraps through the queue's start instead.
 */
export const playerRepeatMode = (state: QueueState, streamsOff = false): RepeatMode =>
  state.repeat === "all" && longerThanWindow(state, streamsOff) ? "off" : state.repeat;

/**
 * The queue to pick back up when JS restarts while the player kept going:
 * [saved], the queue saved last, with its playing entry one the player holds
 * (`withHeldCurrent`: it was saved while its playing song was searched), whole
 * however little of it the player holds. The player's list ([playerKeys]) must
 * be the queue's whole list, or, for a queue longer than the window, songs of
 * the queue that fit a window; the window itself can be some songs behind, so
 * where it starts doesn't count. With YT Music off ([streamsOff]) the player holds
 * only some of the queue's songs too. Null when the player holds something else.
 */
export const keptQueue = (
  saved: QueueState,
  playerKeys: readonly string[],
  streamsOff = false,
): QueueState | null => {
  const state = withHeldCurrent(saved);
  const keys = playerQueueList(state)?.keys ?? [];
  if (keys.length === playerKeys.length && keys.every((key, i) => key === playerKeys[i])) {
    return state;
  }
  if (keys.length <= PLAYER_WINDOW_SIZE && !streamsOff) return null;
  if (playerKeys.length === 0 || playerKeys.length > PLAYER_WINDOW_SIZE) return null;
  const queued = new Set(keys);
  return playerKeys.every((key) => queued.has(key)) ? state : null;
};
