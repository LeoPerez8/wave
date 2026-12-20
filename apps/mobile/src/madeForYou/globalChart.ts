/**
 * Made for you's Western top from weekly YouTube Music charts
 * (docs/spec.md, "Made for you"): read signed out at most once a week while YT
 * Music is on, and kept on the phone, not synced (`home.ytWesternChart`), so
 * Home and the page draw the last chart offline and on a cold launch. Core
 * says when it's due and what to keep (`ytGlobalChart.ts`).
 */
import type { SongRow } from "@wave/client";
import {
  WESTERN_CHARTS,
  westernTop,
  chartAlbum,
  parseYtGlobalChart,
  storedYtGlobalChart,
  withYtGlobalChartRead,
  ytGlobalChartReadDue,
  type MadeForYouChartCopies,
  type YtGlobalChartKept,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { useEffect } from "react";

import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { libraryQuery } from "@/library/sharedQueries";
import { persistedSetting } from "@/lib/persistedSetting";
import { connectivityNow } from "@/native/waveNative";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { YtMusic } from "@/ytmusic/YtMusic";

/** The chart as last read. */
const kept = persistedSetting<YtGlobalChartKept | null>({
  key: "home.ytWesternChart",
  read: parseYtGlobalChart,
  write: storedYtGlobalChart,
});

/** The chart as last read, null before the first read answered; re-renders when a read keeps a new one. */
export const useKeptGlobalChart = kept.useValue;

/** The chart as last read, null before the first read answered: Android Auto's read (`madeForYouNow`). */
export const keptGlobalChart = kept.get;

/** Bound parallel reads and keep the previous week if a country is missing. */
const readWesternTop = Effect.gen(function* () {
  const yt = yield* YtMusic;
  const charts = yield* Effect.forEach(Object.values(WESTERN_CHARTS), (id) => yt.globalChart(id), {
    concurrency: 3,
  });
  if (charts.some((chart) => chart.length === 0)) return [];
  const ranked = westernTop(charts);
  return yield* Effect.forEach(
    ranked,
    (entry) => {
      const { song } = entry;
      if (song.album) return Effect.succeed(entry);
      return yt.searchSongs(`${song.title} ${song.artists.join(" ")}`).pipe(
        Effect.timeout("5 seconds"),
        Effect.map((page) => ({ ...entry, song: chartAlbum(song, page.songs) })),
        Effect.orElseSucceed(() => entry),
      );
    },
    { concurrency: 3 },
  );
});

/** When this session's last read failed; null when none did. */
let failedAt: number | null = null;
let reading = false;

/**
 * Reads the chart again when it's due (none kept, or a week old) and YT Music
 * is on and the phone online; else does nothing. A read that fails, times out
 * or finds no rows leaves the kept chart, and isn't tried again for ten
 * minutes. Off the tap path: the kept chart draws until the new one is kept.
 */
export const readGlobalChartIfDue = (): void => {
  const now = Date.now();
  if (reading || !ytMusicEnabled() || !connectivityNow().online) return;
  if (!ytGlobalChartReadDue(kept.get(), { now, failedAt })) return;
  reading = true;
  void appRuntime
    .runPromise(
      readWesternTop.pipe(
        Effect.timeout("2 minutes"),
        Effect.orElseSucceed(() => []),
      ),
    )
    .then((entries) => {
      const at = Date.now();
      failedAt = entries.length === 0 ? at : null;
      kept.set(withYtGlobalChartRead(kept.get(), entries, at));
    })
    .finally(() => {
      reading = false;
    });
};

/**
 * Reads the chart when it's due, when a reader mounts with YT Music on
 * ([active]), when YT Music is switched on and when the local [day] changes.
 */
export const useGlobalChartRead = (active: boolean, day: string): void => {
  useEffect(() => {
    if (active) readGlobalChartIfDue();
  }, [active, day]);
};

/** The Library songs a chart's rows already are, by the row's video id (Core's `MadeForYouChartCopies`). */
export type ChartCopies = MadeForYouChartCopies<SongRow>;

/** No chart, no copies. */
export const NO_CHART_COPIES: ChartCopies = { byVideo: new Map(), byRecording: new Map() };

/**
 * The Library songs the chart's [songs] already are, in one read each way:
 * the song downloaded from a row's video, and a Library song with a file that
 * is the row's recording (`matchingSongs`).
 */
export const readChartCopies = (songs: readonly NativeYtSong[]) =>
  Effect.flatMap(LibraryStore, (store) =>
    Effect.all({
      byVideo: store.songsWithVideos(songs.map((song) => song.videoId)),
      matching: store.matchingSongs(songs),
    }),
  ).pipe(
    Effect.map(({ byVideo, matching }): ChartCopies => {
      const byRecording = new Map<string, SongRow>();
      matching.forEach((song, index) => {
        if (song !== null && song.path !== null) byRecording.set(songs[index]!.videoId, song);
      });
      return { byVideo, byRecording };
    }),
  );

/**
 * The kept chart's Library copies (`readChartCopies`) as a shared query: read
 * under the chart's [readAt], and again when songs change.
 */
export const chartCopiesQuery = (readAt: number, songs: readonly NativeYtSong[]) =>
  libraryQuery(`home:madeForYou:globalTop:${readAt}`, { tracks: true }, readChartCopies(songs));
