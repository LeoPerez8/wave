import {
  applyPlayerSync,
  savedQueueState,
  type PlayerList,
  type SavedQueueParts,
  type SyncStep,
} from "@wave/core";
import type { NativePlayerState, NativeSyncStep, PlayerItem } from "../native/wavePlayer.ts";
import { canvasDatabase } from "./canvasDatabase";
import { artworkUri } from "./artworkUri";

type Emit = (event: string, value: unknown) => void;
type Item = NonNullable<NativePlayerState["item"]> & { durationMs: number | null };

export const savedQueue = (): SavedQueueParts | null => {
  const saved = canvasDatabase().row(
    "select queue, queue_metadata, queue_index from playback_state where id = 1",
  );
  return saved === undefined
    ? null
    : {
        queue: String(saved.queue),
        metadata: saved.queue_metadata as string | null,
        index: saved.queue_index as number | null,
      };
};

/** The native player's contract over an in-memory copy of the saved queue, with a silent clock. */
export const createPlayer = (emit: Emit) => {
  let list: PlayerList | null = null;
  let positionMs = 0;
  /** When the clock started running from `positionMs`; null while paused. */
  let runningSince: number | null = null;
  const position = (durationMs: number | null): number =>
    Math.min(
      positionMs + (runningSince === null ? 0 : Date.now() - runningSince),
      durationMs ?? Infinity,
    );
  const moveTo = (next: number): void => {
    positionMs = next;
    if (runningSince !== null) runningSince = Date.now();
  };
  const items = new Map<string, Item>();
  const start = (): PlayerList => {
    if (list !== null) return list;
    list = { keys: [], currentKey: null };
    const saved = savedQueue();
    if (saved === null) return list;
    const queue = savedQueueState(saved);
    if (queue === null) return list;
    const { entries, index } = queue;
    list = { keys: entries.map((entry) => entry.key), currentKey: entries[index]?.key ?? null };
    positionMs = Number(
      canvasDatabase().row("select position_ms from playback_state where id = 1")?.position_ms ?? 0,
    );
    for (const entry of entries) {
      const track = canvasDatabase().row(
        "select t.title, t.artist_credit as artist, a.title as album, t.duration_ms, aw.path as artwork from tracks t left join albums a on a.id = t.album_id left join artwork aw on aw.hash = t.artwork_hash where t.id = ?",
        [entry.trackId],
      );
      items.set(entry.key, {
        id: entry.key,
        title: (track?.title as string) ?? null,
        artist: (track?.artist as string) ?? null,
        album: (track?.album as string) ?? null,
        artworkUri: artworkUri(track?.artwork as string | undefined, "original") ?? null,
        durationMs: (track?.duration_ms as number) ?? null,
      });
    }
    return list;
  };
  const getState = (): NativePlayerState => {
    const state = start();
    const item = state.currentKey === null ? null : (items.get(state.currentKey) ?? null);
    return {
      status: item === null ? "idle" : "ready",
      isPlaying: runningSince !== null,
      playWhenReady: runningSince !== null,
      waitingForConnection: false,
      waitRanOut: false,
      errorCode: null,
      index: state.currentKey === null ? null : state.keys.indexOf(state.currentKey),
      positionMs: position(item?.durationMs ?? null),
      durationMs: item?.durationMs ?? null,
      at: Date.now(),
      item,
    };
  };
  return {
    savedQueue: async () => savedQueue(),
    getState: async () => getState(),
    play: async () => {
      runningSince ??= Date.now();
      emit("onPlaybackState", getState());
    },
    pause: async () => {
      positionMs = getState().positionMs;
      runningSince = null;
      emit("onPlaybackState", getState());
    },
    seekTo: async (next: number) => {
      moveTo(next);
      emit("onPlaybackState", getState());
    },
    getItemIds: async () => start(),
    applySync: async (
      steps: readonly NativeSyncStep[],
      added: readonly PlayerItem[],
      _cause: string,
      commandNumber: number,
    ) => {
      const before = start();
      for (const item of added)
        items.set(item.id, {
          ...item,
          artworkUri: artworkUri(item.artworkPath, "original") ?? null,
          durationMs: items.get(item.id)?.durationMs ?? null,
        });
      // The native bridge flattens Core's insertKeys to keys (Queue.toNative).
      const plan = steps.map((step): SyncStep => {
        switch (step.type) {
          case "clear":
            return { type: "clear" };
          case "replace":
            return { type: "replace", keys: step.keys ?? [], index: step.index ?? 0 };
          case "seek":
            return { type: "seek", key: step.key!, index: step.index! };
          case "edit":
            return {
              type: "edit",
              at: step.at!,
              removeCount: step.removeCount!,
              insertKeys: step.keys ?? [],
            };
        }
      });
      list = applyPlayerSync(before, plan);
      const kept = new Set(list.keys);
      for (const key of items.keys()) if (!kept.has(key)) items.delete(key);
      // A play's start position (Core's pending start) goes with the step that loads its item.
      const startAt = steps.flatMap((step) =>
        step.positionMs === undefined ? [] : [step.positionMs],
      );
      if (before.currentKey !== list.currentKey || startAt.length > 0) moveTo(startAt.at(-1) ?? 0);
      if (before.currentKey !== list.currentKey) {
        emit("onItemTransition", { itemId: list.currentKey, reason: "sync", commandNumber });
      }
      emit("onPlaybackState", getState());
      return list.currentKey;
    },
  };
};
