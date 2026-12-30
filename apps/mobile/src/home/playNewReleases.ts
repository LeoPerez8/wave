/**
 * The Play on New from Artists You Follow's header: the section's releases in its order, each
 * one's songs in album order, the Library's songs playing their files. The first release read
 * replaces the queue ("New queue playing", with Undo); the others join its end, in order, as
 * they're read, and one that couldn't be read is left out (Core's `followPlaySources`,
 * `followPlayStep`). The queue doesn't continue into a Magic Queue until the last one is added
 * (`fillingPlay`).
 */
import {
  FOLLOW_PLAY_CONTEXT,
  followPlaySources,
  followPlayStep,
  ytAlbumSongs,
  type FollowPlaySource,
  type FollowRelease,
  type MixedSong,
  type QueueContext,
} from "@wave/core";
import { songHasFile, type SongRow } from "@wave/client";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";

import { freeTurn } from "@/lib/backgroundWork";
import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { appendDiscoverSongs, playDiscoverSongs } from "@/playback/actions";
import { fillingPlay } from "@/playback/fillingPlay";
import { queueState } from "@/playback/Queue";
import { followedArtistsEnabled } from "@/settings/followedArtists";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { askYtMusic } from "@/ytmusic/askYtMusic";
import { withSearchTurn } from "@/ytmusic/searchAllowance";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { YtMusicError } from "@/ytmusic/YtMusic";

type Listed = MixedSong<NativeYtSong, SongRow>;

/** [source]'s songs in album order, or null when they couldn't be read. */
export const releaseSongsOf = async (
  source: FollowPlaySource,
  title: string,
): Promise<Listed[] | null> => {
  if (source.kind === "library") {
    const album = await appRuntime
      .runPromise(Effect.flatMap(LibraryStore, (store) => store.getAlbum(source.albumId)))
      .catch(() => null);
    return album === null
      ? null
      : album.tracks.map((track): Listed => ({ source: "library", track }));
  }
  const result = await askYtMusic((yt) =>
    withSearchTurn(
      "search",
      title,
      Effect.gen(function* () {
        if (!followedArtistsEnabled() || !ytMusicEnabled())
          return yield* Effect.fail(new YtMusicError({ reason: "disabled" }));
        return yield* yt.album(source.browseId);
      }),
    ),
  ).catch(() => null);
  return result === null || Result.isFailure(result)
    ? null
    : ytAlbumSongs(source.browseId, result.success).map((song): Listed => ({
        source: "stream",
        song,
      }));
};

/** How many of [songs] can play: the YT Music ones, and the Library's with a file. */
const playableCount = (songs: readonly Listed[] | null): number | null =>
  songs === null ? null : songs.filter((s) => s.source === "stream" || songHasFile(s.track)).length;

let plays = 0;

/**
 * Plays [cards] (the section's, newest first); resolves false when none of them could play.
 * [onPlaying] runs once its first release plays, while the rest are still being added.
 */
export const playNewReleases = async (
  cards: readonly FollowRelease[],
  onPlaying: () => void = () => {},
): Promise<boolean> => {
  plays += 1;
  const sources = followPlaySources(cards, {
    ytMusic: followedArtistsEnabled() && ytMusicEnabled(),
  });
  return playInTurn(
    sources.map(
      (source) => () =>
        releaseSongsOf(source, cards.find((r) => r.key === source.key)?.title ?? ""),
    ),
    { kind: FOLLOW_PLAY_CONTEXT, id: `${Date.now()}-${plays}` },
    onPlaying,
  );
};

/**
 * Plays what [reads] give, one after the other, as a queue under [context]: the first with songs
 * replaces the queue, the others join its end. A later play stops this one, even under the same
 * context. Resolves false when none could play.
 */
export const playInTurn = async (
  reads: readonly (() => Promise<Listed[] | null>)[],
  context: QueueContext,
  onPlaying: () => void = () => {},
): Promise<boolean> => {
  fillingPlay.set(context);
  try {
    return await addReleases(reads, context, onPlaying);
  } finally {
    if (fillingPlay.get() === context) fillingPlay.set(null);
  }
};

const addReleases = async (
  reads: readonly (() => Promise<Listed[] | null>)[],
  context: QueueContext,
  onPlaying: () => void,
): Promise<boolean> => {
  let started = false;
  for (const read of reads) {
    const songs = await read();
    // Once the first release plays, the rest are added in the background, each on a free turn.
    if (started) await freeTurn("new-release play");
    // A later play took over: nothing failed.
    if (fillingPlay.get() !== context) return true;
    const step = followPlayStep(
      { started, context: queueState.get().context, play: context },
      playableCount(songs),
    );
    if (step === "stop") break;
    if (step === "skip" || songs === null) continue;
    if (step === "play") {
      await playDiscoverSongs(songs, undefined, context, { shuffle: false });
      started = true;
      onPlaying();
    } else await appendDiscoverSongs(songs);
  }
  return started;
};
