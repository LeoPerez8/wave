/**
 * Times how long a play, pause, skip or song tap takes to be heard (#3390), from the finger's lift
 * to the player's report, for the app log's speed summary. It hears the taps the log already
 * counts, and the player's state as it changes: no control and no screen knows of it.
 */
import { createSoundWaits, currentEntry, streamedTrackId, type SoundAsk } from "@wave/core";

import { interactionCounter, onInteractionCounted } from "@/lib/interactionCounts";
import { registerSoundSummary } from "@/lib/timing";
import { speedLine } from "@/log/appLog";
import { SPEED_LOG } from "@/log/speedLogMode";

import { playbackState } from "./Player";
import { queueState } from "./Queue";

let listening = false;

/** Starts timing taps to sound, once per JS runtime. */
export const listenForSound = (): void => {
  if (listening || SPEED_LOG !== "new") return;
  listening = true;
  const waits = createSoundWaits({
    now: () => performance.now(),
    write: (line) => speedLine("info", line, "slow sound"),
  });
  const report = (): void => {
    const { isPlaying, playWhenReady, item } = playbackState.get();
    waits.reported({
      isPlaying,
      playWhenReady,
      itemId: item?.id ?? null,
      streamed: () => streamedTrackId(currentEntry(queueState.get())?.trackId ?? ""),
    });
  };
  report();
  playbackState.subscribe(report);
  onInteractionCounted((kind) => {
    const ask: SoundAsk | null =
      kind === "playPause"
        ? playbackState.get().playWhenReady
          ? "pause"
          : "play"
        : kind === "skip" || kind === "songTap"
          ? kind
          : null;
    if (ask !== null) waits.asked(ask, interactionCounter.touchAt() ?? performance.now());
  });
  registerSoundSummary((since) => {
    const line = waits.take(since);
    return line === null ? [] : [line];
  });
};
