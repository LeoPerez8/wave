/**
 * The canvas's answer to YouTube Music's global chart read (Made for you's Global top): no song is
 * invented, the rows are the snapshot's songs. Seven are the Library's own (the same title,
 * artist and length, so they match as the same recording and play the file); the others are
 * listed a minute longer, so they stay YouTube Music's and stream. Place 4 is left out, as the
 * read leaves out a row YouTube Music greys out, so the rows after it keep their places.
 */
import type { SongRow } from "@wave/client";
import { artworkUri } from "@wave/client/artworkUri";

import type { NativeYtChartEntry, NativeYtSong } from "@/native/waveYtMusic";

import { readLibrary } from "./libraryRead";
import { getCanvasParams } from "./params";

/** The chart places the canvas lists, and the Library's own among them. */
const PLACES = 51;
const DROPPED = 4;
const libraryPlace = (position: number): boolean => [2, 6, 11, 19, 27, 36, 44].includes(position);

/**
 * The scenario whose read never answers, so the page waits on "Getting the chart…". Home asks
 * for the chart as the canvas boots, before a scenario runs, so the hold goes by the URL.
 */
export const LOADING_SCENARIO = "smart-global-top-loading";

const ytSong = (song: SongRow, videoId: string, longer: boolean): NativeYtSong => ({
  videoId,
  title: song.title,
  artists: [song.artist],
  album: null,
  albumId: null,
  durationMs: song.durationMs + (longer ? 60_000 : 0),
  artworkUrl: artworkUri(song, "medium") ?? null,
  explicit: false,
  videoType: "MUSIC_VIDEO_TYPE_OMV",
});

/** The chart the canvas's YouTube Music answers: one song per artist with a cover, spread over the Library. */
export const canvasGlobalChart = async (): Promise<readonly NativeYtChartEntry[]> => {
  if (getCanvasParams().state === LOADING_SCENARIO) return new Promise(() => {});
  const songs = await readLibrary((store) => store.listSongs);
  const artists = new Set<string>();
  const picks = songs.filter((song) => {
    if (song.artworkPath === null || song.path === null || artists.has(song.artist)) return false;
    artists.add(song.artist);
    return true;
  });
  const step = Math.max(1, Math.floor(picks.length / PLACES));
  return picks
    .filter((_, index) => index % step === 0)
    .slice(0, PLACES)
    .map((song, index) => ({ song, position: index + 1 }))
    .filter(({ position }) => position !== DROPPED)
    .map(({ song, position }) => ({
      position,
      song: ytSong(song, `canvas-chart-${song.id}`, !libraryPlace(position)),
    }));
};
