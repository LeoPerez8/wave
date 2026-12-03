import { recapSong, recapSongPlayable, settleUnsearched, ytTrackId } from "@wave/core";
import * as Effect from "effect/Effect";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { songHasFile, type PlayableSongRow } from "@wave/client";
import { appRuntime } from "@/library/runtime";
import { online, subscribeConnectivity } from "@/native/waveNative";
import { Player, playbackState } from "@/playback/Player";
import { Queue, toQueueTrack, type QueueLoan } from "@/playback/Queue";
import { persistedSetting } from "@/lib/persistedSetting";
import { ytQueueTrack } from "@/playback/ytQueueTracks";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { searchRecordingInTurn } from "@/ytmusic/askYtMusic";
import type { YtMusic } from "@/ytmusic/YtMusic";

import type { LoadedRecap, StatsSong } from "./Stats";
import {
  createRecapMusicSearchCache,
  recapSearchedSongForSlide,
  recapUnsearchedSong,
  type RecapMusicSearchResult,
} from "./recapMusicSearch";

type RecapMusicSong =
  | { readonly source: "library"; readonly track: PlayableSongRow }
  | Extract<StatsSong, { readonly source: "stream" }>;

type MusicEffect = Effect.Effect<void, unknown, Player | Queue | YtMusic>;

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
  const ytMusicOn = useYtMusicEnabled();
  const isOnline = useSyncExternalStore(subscribeConnectivity, online);
  const loan = useRef<QueueLoan | null>(null);
  const steps = useRef<Promise<void>>(Promise.resolve());
  const searches = useRef<ReturnType<typeof createRecapMusicSearchCache> | null>(null);
  if (searches.current === null) {
    searches.current = createRecapMusicSearchCache(async (track) => {
      const song = recapUnsearchedSong(track);
      const answer = await searchRecordingInTurn("playing", song);
      if (answer === null) return null;
      const settled = settleUnsearched(song, answer);
      return settled.kind === "found" ? settled.becomes.song : null;
    });
  }

  const featuredMissing = useMemo(() => {
    if (recap?.slides[index]?.kind !== "topSongs") return null;
    const song = recapSong(recap.slides, index, { playingBefore });
    return song?.item.source === "library" && !songHasFile(song.item.track)
      ? song.item.track
      : null;
  }, [recap, index, playingBefore]);
  const [searched, setSearched] = useState<RecapMusicSearchResult | null>(null);

  // Search after the slide has rendered. The result is cached even if its slide has passed;
  // the music row below only accepts it for the slide that asked, so it cannot start late.
  useEffect(() => {
    if (featuredMissing === null || !ytMusicOn || !isOnline) return;
    let mounted = true;
    void searches.current!.search(featuredMissing).then((song) => {
      if (mounted) setSearched({ slide: index, trackId: featuredMissing.id, song });
    });
    return () => {
      mounted = false;
    };
  }, [featuredMissing, index, isOnline, ytMusicOn]);

  const row = useMemo<RecapMusicSong | null>(() => {
    const song =
      recap === undefined || recap === null
        ? null
        : recapSong(recap.slides, index, { playingBefore });
    if (song === null) return null;
    if (song.item.source === "library") {
      if (!songHasFile(song.item.track)) {
        const found = recapSearchedSongForSlide(searched, index, song.item.track.id);
        return found !== null &&
          recapSongPlayable("stream", {
            hasFile: false,
            ytMusicOn,
            online: isOnline,
          })
          ? { source: "stream", song: found }
          : null;
      }
      return recapSongPlayable("library", {
        hasFile: true,
        ytMusicOn,
        online: isOnline,
      })
        ? { source: "library", track: song.item.track }
        : null;
    }
    if (
      !recapSongPlayable("stream", {
        hasFile: false,
        ytMusicOn,
        online: isOnline,
      })
    )
      return null;
    return song.item;
  }, [recap, index, isOnline, playingBefore, searched, ytMusicOn]);

  // Whether the stories are held (or Share is open) as each step runs.
  const held = useRef(paused);

  // Mute is a separate audio stage, below the player's crossfade volume.
  // Apply it before a Recap track starts and whenever the saved choice changes.
  useEffect(() => {
    if (!canControlMusic.current) return;
    runAfter(steps, changePlayerMute(muted));
  }, [muted]);

  // A new slide's song takes over; the same song goes on playing.
  const played = useRef<string | null>(null);
  useEffect(() => {
    if (row === null) {
      if (loan.current === null) return;
      played.current = null;
      runAfter(
        steps,
        Effect.gen(function* () {
          const lent = loan.current;
          loan.current = null;
          if (lent !== null) yield* lent.giveBack;
        }),
      );
      return;
    }
    const id = row.source === "library" ? String(row.track.id) : ytTrackId(row.song.videoId);
    if (id === played.current) return;
    played.current = id;
    runAfter(
      steps,
      Effect.gen(function* () {
        loan.current ??= yield* (yield* Queue).borrow;
        const track =
          row.source === "library" ? toQueueTrack(row.track) : yield* ytQueueTrack(row.song);
        yield* loan.current.play(track);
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
