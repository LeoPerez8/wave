import {
  readSnapshotSongVideoId,
  recapSong,
  recapSongPlayable,
  settleUnsearched,
  ytSongArtist,
  ytTrackId,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { songHasFile, type PlayableSongRow } from "@wave/client";
import { appRuntime } from "@/library/runtime";
import { online, subscribeConnectivity } from "@/native/waveNative";
import { Player, playbackState } from "@/playback/Player";
import { Queue, toQueueTrack, type QueueTrack } from "@/playback/Queue";
import { persistedSetting } from "@/lib/persistedSetting";
import { ytQueueTrack } from "@/playback/ytQueueTracks";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { searchRecordingInTurn } from "@/ytmusic/askYtMusic";
import type { YtMusic } from "@/ytmusic/YtMusic";

import type { LoadedRecap, StatsSong } from "./Stats";
import {
  createRecapMusicSearchCache,
  recapSearchedSong,
  recapUnsearchedSong,
  type RecapMusicSearchResult,
} from "./recapMusicSearch";
import { createRecapMusicLoan } from "./recapMusicLoan";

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

/** All three posters share the top song. Sharing pauses it and closing restores the queue. */
export function useRecapMusic(
  recap: LoadedRecap | null | undefined,
  paused: boolean,
): {
  readonly song: { title: string; artist: string } | null;
  readonly canMute: boolean;
  readonly muted: boolean;
  readonly toggleMute: () => void;
} {
  const [playingBefore] = useState(() => playbackState.get().playWhenReady);
  const canControlMusic = useRef(!playingBefore);
  const muted = mutedSetting.useValue();
  const ytMusicOn = useYtMusicEnabled();
  const isOnline = useSyncExternalStore(subscribeConnectivity, online);
  const steps = useRef<Promise<void>>(Promise.resolve());
  const music = useRef<ReturnType<typeof createRecapMusicLoan<QueueTrack>> | null>(null);
  if (music.current === null) {
    music.current = createRecapMusicLoan<QueueTrack>({
      muted,
      borrow: async () => {
        const lent = await appRuntime.runPromise(Effect.flatMap(Queue, (queue) => queue.borrow));
        return {
          play: (track) => appRuntime.runPromise(lent.play(track)),
          giveBack: () => appRuntime.runPromise(lent.giveBack),
        };
      },
      setMuted: (next) => appRuntime.runPromise(changePlayerMute(next)),
      pause: () => appRuntime.runPromise(Effect.flatMap(Player, (p) => p.pause)),
      resume: () => appRuntime.runPromise(Effect.flatMap(Player, (p) => p.play)),
    });
  }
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
    if (recap === undefined || recap === null) return null;
    const song = recapSong(recap.slides, 0, { playingBefore });
    return song?.item.source === "library" && !songHasFile(song.item.track)
      ? song.item.track
      : null;
  }, [recap, playingBefore]);
  const [searched, setSearched] = useState<RecapMusicSearchResult | null>(null);

  // Search after the slide has rendered. The result is cached even if its slide has passed;
  // the music row below only takes it for the song on screen, so it cannot start late.
  useEffect(() => {
    if (featuredMissing === null || !ytMusicOn || !isOnline) return;
    let mounted = true;
    void searches.current!.search(featuredMissing).then((song) => {
      if (mounted) setSearched({ trackId: featuredMissing.id, song });
    });
    return () => {
      mounted = false;
    };
  }, [featuredMissing, isOnline, ytMusicOn]);

  const row = useMemo<RecapMusicSong | null>(() => {
    const song =
      recap === undefined || recap === null ? null : recapSong(recap.slides, 0, { playingBefore });
    if (song === null) return null;
    if (song.item.source === "library") {
      if (!songHasFile(song.item.track)) {
        const found = recapSearchedSong(searched, song.item.track.id);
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
    // A song known only from its plays has no video until a tap on it finds one.
    if (readSnapshotSongVideoId(song.item.song.videoId) !== null) return null;
    if (
      !recapSongPlayable("stream", {
        hasFile: false,
        ytMusicOn,
        online: isOnline,
      })
    )
      return null;
    return song.item;
  }, [recap, isOnline, playingBefore, searched, ytMusicOn]);

  // Whether Share is open as each step runs.
  const held = useRef(paused);

  // The saved mute preference is applied only while this Recap holds the queue loan.
  useEffect(() => {
    if (!canControlMusic.current) return;
    runAfter(
      steps,
      Effect.promise(() => music.current!.setMuted(muted)),
    );
  }, [muted]);

  // A late match can start playing once the library recording is resolved.
  const played = useRef<string | null>(null);
  useEffect(() => {
    if (row === null) {
      played.current = null;
      runAfter(
        steps,
        Effect.promise(() => music.current!.silent()),
      );
      return;
    }
    const id = row.source === "library" ? String(row.track.id) : ytTrackId(row.song.videoId);
    if (id === played.current) return;
    played.current = id;
    runAfter(
      steps,
      Effect.gen(function* () {
        const track =
          row.source === "library" ? toQueueTrack(row.track) : yield* ytQueueTrack(row.song);
        yield* Effect.promise(() => music.current!.play(track, held.current));
      }),
    );
  }, [row]);

  // The share preview pauses the music until it closes.
  useEffect(() => {
    if (held.current === paused) return;
    held.current = paused;
    runAfter(
      steps,
      Effect.promise(() => music.current!.hold(paused)),
    );
  }, [paused]);

  // Leaving gives the queue back.
  useEffect(
    () => () => {
      music.current!.leave();
      runAfter(
        steps,
        Effect.promise(() => music.current!.close()),
      );
    },
    [],
  );

  return {
    song:
      row === null
        ? null
        : row.source === "library"
          ? { title: row.track.title, artist: row.track.artist }
          : { title: row.song.title, artist: ytSongArtist(row.song) },
    canMute: !playingBefore,
    muted,
    toggleMute: () => mutedSetting.set(!mutedSetting.get()),
  };
}
