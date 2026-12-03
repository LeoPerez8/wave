import { recapSong } from "@wave/core";
import * as Effect from "effect/Effect";
import { useEffect, useMemo, useRef, useState } from "react";

import { songHasFile } from "@wave/client";
import { appRuntime } from "@/library/runtime";
import { Player, playbackState } from "@/playback/Player";
import { Queue, toQueueTrack, type QueueLoan } from "@/playback/Queue";
import { persistedSetting } from "@/lib/persistedSetting";

import type { LoadedRecap } from "./Stats";

type MusicEffect = Effect.Effect<void, unknown, Player | Queue>;

/** Whether Recap music is muted, kept on this phone and outside account sync. */
const mutedSetting = persistedSetting<boolean>({
  key: "recaps.muted",
  read: (stored) => stored === "true",
  write: (muted) => (muted ? "true" : null),
});

/** Runs [effect] after the steps already in [steps], so the player's steps keep the order they were asked in. */
const runAfter = (steps: { current: Promise<void> }, effect: MusicEffect): void => {
  steps.current = steps.current.then(() => appRuntime.runPromise(effect)).catch(() => {});
};

const changePlayerMute = (muted: boolean): MusicEffect =>
  Effect.gen(function* () {
    yield* (yield* Player).setMuted(muted);
  });

/**
 * A Recap's music while its stories show (Core's `recapSong`): with nothing
 * playing as they open, the song slide `index` features, else the Recap's #1,
 * plays in place of the queue; holding a slide (`paused`) pauses it. Leaving
 * gives the queue back as it was, paused where it was. With something
 * playing, it's left alone.
 */
export function useRecapMusic(
  recap: LoadedRecap | null | undefined,
  index: number,
  paused: boolean,
): { readonly canMute: boolean; readonly muted: boolean; readonly toggleMute: () => void } {
  const [playingBefore] = useState(() => playbackState.get().playWhenReady);
  const canControlMusic = useRef(!playingBefore);
  const muted = mutedSetting.useValue();
  const loan = useRef<QueueLoan | null>(null);
  const steps = useRef<Promise<void>>(Promise.resolve());

  const row = useMemo(() => {
    const song =
      recap === undefined || recap === null
        ? null
        : recapSong(recap.slides, index, { playingBefore });
    // A streamed #1 stays silent: Recap music plays only files.
    return song?.item.source === "library" && songHasFile(song.item.track) ? song.item.track : null;
  }, [recap, index, playingBefore]);

  // Whether the stories are held (or Share is open) as each step runs.
  const held = useRef(paused);

  // Mute is a separate audio stage, below the player's crossfade volume.
  // Apply it before a Recap track starts and whenever the saved choice changes.
  useEffect(() => {
    if (!canControlMusic.current) return;
    runAfter(steps, changePlayerMute(muted));
  }, [muted]);

  // A new slide's song takes over; the same song goes on playing.
  const played = useRef<number | null>(null);
  useEffect(() => {
    if (row === null || row.id === played.current) return;
    played.current = row.id;
    runAfter(
      steps,
      Effect.gen(function* () {
        loan.current ??= yield* (yield* Queue).borrow;
        yield* loan.current.play(toQueueTrack(row));
        // Held before the song could start (while the Recap loaded): it waits, paused.
        if (held.current) yield* (yield* Player).pause;
      }),
    );
  }, [row]);

  // Holding a slide pauses the music, letting go resumes it.
  useEffect(() => {
    if (held.current === paused) return;
    held.current = paused;
    runAfter(
      steps,
      Effect.gen(function* () {
        if (loan.current === null) return;
        const player = yield* Player;
        yield* paused ? player.pause : player.play;
      }),
    );
  }, [paused]);

  // Leaving gives the queue back.
  useEffect(
    () => () =>
      runAfter(
        steps,
        Effect.gen(function* () {
          if (canControlMusic.current) yield* Effect.ignore(changePlayerMute(false));
          const lent = loan.current;
          loan.current = null;
          if (lent !== null) yield* lent.giveBack;
        }),
      ),
    [],
  );

  return {
    canMute: !playingBefore,
    muted,
    toggleMute: () => mutedSetting.set(!mutedSetting.get()),
  };
}
