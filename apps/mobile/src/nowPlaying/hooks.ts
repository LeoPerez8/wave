import {
  cornerGround,
  currentEntry,
  groundGradient,
  NOW_PLAYING_FADE,
  plainGround,
  type ArtworkPalette,
  type GradientTheme,
  type Ground,
  type GroundFade,
  type GroundGradient,
  type QueueEntry,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { AppState, useColorScheme } from "react-native";

import { onLibraryChange } from "@/library/libraryChanges";
import { LibraryStore } from "@/library/LibraryStore";
import { type TrackDetails } from "@wave/client";
import { appRuntime } from "@/library/runtime";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { queueState } from "@/playback/Queue";
import {
  learnUnknownQueueTracks,
  queuedYtSong,
  queueTracks,
  type QueueTrack,
} from "@/playback/queueTracks";
import { savedYtQueueTracks } from "@/playback/savedYtTracks";
import { useNowPlayingColours } from "@/settings/pageGradient";
import { useThemeColor } from "@/theme/useThemeColor";
import { useFollowWhileShown } from "./closedFollow";
import { usePlayingSongAnswer, usePlayingSongTarget } from "./playingSong";
import { createTrackDetailsCache } from "./trackDetailsCache";

/**
 * Keeps the playing Library track's details and artwork palette warm outside React while Now
 * Playing is closed, so opening right after a song change has them on commit 1 (#1547).
 */
export const playingTrackDetails = createTrackDetailsCache({
  currentTrackId: () => currentEntry(queueState.get())?.trackId ?? null,
  subscribeQueue: queueState.subscribe,
  read: (libraryId) =>
    appRuntime.runPromise(
      Effect.gen(function* () {
        const store = yield* LibraryStore;
        return yield* store.trackDetails(libraryId);
      }),
    ),
  onLibraryChange,
  active: {
    get: () => AppState.currentState !== "background",
    subscribe: (listener) => {
      const subscription = AppState.addEventListener("change", () => listener());
      return () => subscription.remove();
    },
  },
});

/**
 * The playing track's album and artist (for the links) and palette, from the
 * library; null for a YT Music song, which isn't in it. Reads synchronously
 * from `playingTrackDetails` so opening Now Playing after a song change has
 * details and palette in its first commit; closed, it subscribes to nothing.
 */
export const useTrackDetails = (trackId: string | null, shown = true): TrackDetails | null => {
  const details = useFollowWhileShown(
    playingTrackDetails.subscribe,
    () => playingTrackDetails.get(trackId),
    shown,
    trackId,
  );
  useEffect(() => {
    if (shown && trackId !== null) playingTrackDetails.ensure(trackId);
  }, [shown, trackId]);
  return details !== null && String(details.id) === trackId ? details : null;
};

/**
 * The YT Music song [trackId] streams, as the queue keeps it (`queuedYtSong`):
 * null for a Library track. Closed, it catches up once playback is quiet (`closedFollow.ts`).
 */
export const usePlayingYtSong = (trackId: string | null, shown = true): NativeYtSong | null => {
  const track = useFollowWhileShown(
    queueTracks.subscribe,
    () => (trackId === null ? null : (queueTracks.get().get(trackId) ?? null)),
    shown,
    trackId,
  );
  return useMemo(() => (track === null ? null : queuedYtSong(track)), [track]);
};

/** A Library track and its file. */
export interface LibraryFile {
  readonly id: number;
  readonly path: string;
}

/** The shared playing-song answer's file; unread until settlement or an early gesture. */
export const useDownloadedFile = (
  ytSong: NativeYtSong | null,
  shown = true,
): LibraryFile | null | undefined => {
  const target = usePlayingSongTarget(ytSong === null ? null : `yt:${ytSong.videoId}`, ytSong);
  const answer = usePlayingSongAnswer(target, shown);
  if (ytSong === null) return null;
  if (answer === undefined) return undefined;
  const track = answer.track;
  return track?.path == null ? null : { id: track.id, path: track.path };
};

/**
 * The palette Now Playing is tinted from: the Library track's artwork's, or a
 * YT Music song's cached cover's (kept with the queue's tracks). Closed, it
 * catches up once playback is quiet (`closedFollow.ts`).
 */
export const useNowPlayingPalette = (
  trackId: string | null,
  details: TrackDetails | null,
  shown = true,
): ArtworkPalette | null => {
  const streamed = useFollowWhileShown(
    queueTracks.subscribe,
    () =>
      trackId === null || details !== null
        ? null
        : (queueTracks.get().get(trackId)?.palette ?? null),
    shown,
    trackId,
  );
  return details?.palette ?? streamed;
};

const isHex = (colour: string): boolean => /^#[0-9a-f]{6}$/i.test(colour);

/** Now Playing's ground with text over all of it: the whole height kept readable. */
const TEXT_EVERYWHERE = { ...NOW_PLAYING_FADE, legibleFrom: 0 };

/**
 * The theme's colours a ground is toned for: Wave's ink and graphite at
 * 4.5:1 and the primary colour at its fade's own contrast. Null while the
 * theme's colours aren't plain hex, with the ground to lie plain.
 */
const useGroundTheme = (): { readonly theme: GradientTheme | null; readonly ground: string } => {
  const scheme = useColorScheme() === "dark" ? "dark" : "light";
  const ground = useThemeColor("background");
  const foreground = useThemeColor("foreground");
  const secondary = useThemeColor("secondary");
  const accent = useThemeColor("accent");
  return useMemo(() => {
    const ink = [foreground, secondary];
    const ready = isHex(ground) && isHex(accent) && ink.every(isHex);
    return { theme: ready ? { scheme, ground, ink, primary: accent } : null, ground };
  }, [scheme, ground, foreground, secondary, accent]);
};

/**
 * [palette]'s ground along [fade] for [theme] (Core's `groundGradient`), or [ground] plain while
 * the theme's colours aren't plain hex.
 */
const themedStops = (
  palette: ArtworkPalette | null,
  theme: GradientTheme | null,
  ground: string,
  fade: GroundFade,
): GroundGradient =>
  theme === null
    ? [
        { color: ground, at: 0 },
        { color: ground, at: 1 },
      ]
    : groundGradient(palette, theme, fade);

/**
 * The ground for [palette] along [fade] (Core's `groundGradient`), toned so
 * Wave's ink and graphite keep 4.5:1, and the primary colour [fade]'s own
 * contrast, where [fade] keeps text. The
 * plain ground without a palette, or while the theme's colours aren't plain hex.
 */
export const useThemedGround = (
  palette: ArtworkPalette | null,
  fade: GroundFade,
): GroundGradient => {
  const { theme, ground } = useGroundTheme();
  return useMemo(() => themedStops(palette, theme, ground, fade), [palette, fade, theme, ground]);
};

/**
 * The ground for the playing artwork. On the player, its main colour in the
 * top-left corner and its second in the top-right (Core's `cornerGround`), text
 * kept readable from the title down. [textEverywhere] (Lyrics, the Queue)
 * keeps today's vertical fade, main colour through second into the theme's
 * ground, readable all the way down. With cover colours off all three views
 * use the plain ground, regardless of the page tint.
 */
export const useNowPlayingGround = (
  palette: ArtworkPalette | null,
  textEverywhere: boolean,
): Ground => {
  const tinted = useNowPlayingColours();
  const { theme, ground } = useGroundTheme();
  const shown = tinted ? palette : null;
  return useMemo(
    () =>
      textEverywhere || theme === null
        ? plainGround(themedStops(shown, theme, ground, TEXT_EVERYWHERE))
        : cornerGround(shown, theme),
    [shown, textEverywhere, theme, ground],
  );
};

/**
 * The queue's tracks by id, as the Queue service learned them with the
 * commands that queued them, so the rows are filled on the first frame. Only
 * tracks it doesn't know (a queue picked back up from the player after JS
 * restarted) are looked up in the library, once for the app's lifetime.
 */
export const useQueueTracks = (entries: readonly QueueEntry[]): ReadonlyMap<string, QueueTrack> => {
  const tracks = useSyncExternalStore(queueTracks.subscribe, queueTracks.get);
  useEffect(() => {
    void appRuntime.runPromise(
      // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
      LibraryStore.use((store) =>
        learnUnknownQueueTracks(entries, store.songsByIds, (ids) => savedYtQueueTracks(ids, store)),
      ),
    );
  }, [entries]);
  return tracks;
};
