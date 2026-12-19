/**
 * Made for you (phase 1 of smart playlists, spec #2420): fixed playlists Wave
 * builds on the phone from the Library and the owner's listening. Nothing is
 * created, edited or deleted: each one exists while it has songs, shows on
 * Home's Made for you section and plays from its page.
 *
 * Everything here is pure: the app reads the inputs and draws the result.
 * Each playlist is a rule over [MadeForYouInputs]; a later one adds its id,
 * its inputs and its rule, and takes its place in Home's order:
 * Throwbacks' steps, New releases for you, Global top, Forgotten favorites,
 * Just arrived, Never played.
 */

import type { Catalogue } from "./catalogueEn.ts";
import type { PlayContext } from "./playEvents.ts";

/**
 * A playlist of Made for you, by its fixed id. The ids are what a choice to
 * show one in Playlists will keep, so they never change.
 */
export type MadeForYouId = "global-top" | "forgotten-favorites" | "just-arrived" | "never-played";

/** Every playlist of Made for you, in Home's order. */
const MADE_FOR_YOU_IDS: readonly MadeForYouId[] = [
  "global-top",
  "forgotten-favorites",
  "just-arrived",
  "never-played",
];

/** Whether [id] names a playlist of Made for you (a page opened by a link, say). */
export const isMadeForYouId = (id: string): id is MadeForYouId =>
  (MADE_FOR_YOU_IDS as readonly string[]).includes(id);

/**
 * The play context kind of a smart playlist; its id is the playlist's. Its
 * plays count like any other, and for none of the owner's playlists (From
 * your library).
 */
export const SMART_PLAY_CONTEXT = "smart";

/** The context a play from the smart playlist [id] records. */
export const smartPlayContext = (id: MadeForYouId): PlayContext => ({
  kind: SMART_PLAY_CONTEXT,
  id,
});

/** A Library song as the rules read it: its id and when it entered the Library. */
export interface MadeForYouSong {
  readonly id: number;
  readonly addedAt: number;
}

/**
 * A Library song's listening, as Forgotten favorites and Never played read it:
 * one light row per Library song (no title, no cover), from which they pick
 * the few whose full rows the app then reads (`madeForYouSongsToRead`).
 * Counted plays are Stats': imported ones, other phones' and the song's
 * streams count.
 */
export interface MadeForYouListening extends MadeForYouSong {
  /**
   * What makes it the same song on another phone (Core's `recordingKey`):
   * Never played's daily draw scores it, so phones with the same Library pick
   * the same songs. Null until the Library is keyed; the id stands in.
   */
  readonly recordingKey: string | null;
  /** When its latest counted play started; null when it has none. */
  readonly lastCountedAt: number | null;
  /**
   * Whether it has a counted play that started before today's local midnight
   * (`madeForYouToday`): a song first played today stays in Never played
   * until tomorrow.
   */
  readonly countedBeforeToday: boolean;
  /** When it became a favorite; null when it isn't one. */
  readonly starredAt: number | null;
}

/** A Library song, or (for the playlists that stream) a YouTube Music song the Library lacks. */
export type MadeForYouTrack<S, Y> =
  | { readonly source: "library"; readonly track: S }
  | { readonly source: "stream"; readonly song: Y };

/** One song of a playlist, with what its row shows besides the song. */
export type MadeForYouEntry<S, Y> = MadeForYouTrack<S, Y> & {
  /** Global top: its place on the chart. */
  readonly position?: number;
};

/** A song YouTube Music lists (Global top's chart): its video is what the rules know it by. */
export interface MadeForYouStream {
  readonly videoId: string;
}

/** One row of the kept chart: its place (1 is the top) and its song. */
export interface MadeForYouChartEntry<Y> {
  readonly position: number;
  readonly song: Y;
}

/**
 * The Library songs the chart's videos already are, by the chart's video id:
 * the song downloaded from that video ([byVideo]), else a Library song with a
 * file that is the same recording ([byRecording]).
 */
export interface MadeForYouChartCopies<S> {
  readonly byVideo: ReadonlyMap<string, S>;
  readonly byRecording: ReadonlyMap<string, S>;
}

/** What the rules read: the app gathers them in one pass. */
export interface MadeForYouInputs<
  S extends MadeForYouSong,
  Y extends MadeForYouStream = MadeForYouStream,
> {
  readonly now: number;
  /**
   * The Library songs added from `justArrivedFrom(now)` on. Older songs may be
   * among them: the rule leaves them out.
   */
  readonly arrived: readonly S[];
  /**
   * The Library songs' listening. The read may leave out songs neither rule
   * can pick at [now] (played before today and no forgotten favorite: last
   * activity from `forgottenFavoritesBefore(now)` on); the rules decide.
   */
  readonly listening: readonly MadeForYouListening[];
  /**
   * The full rows of the songs `madeForYouSongsToRead` names, by id. A picked
   * song whose row isn't here yet (its read on its way) is left out.
   */
  readonly rows: ReadonlyMap<number, S>;
  /** Whether the owner dislikes [song]: a disliked song is in none of them. */
  readonly disliked: (song: MadeForYouSong) => boolean;
  /** Whether the owner dislikes the YouTube Music video [videoId]. */
  readonly dislikedVideo: (videoId: string) => boolean;
  /** Whether YT Music is on: Global top exists only then. */
  readonly ytMusic: boolean;
  /**
   * The kept global chart, its top 50 places in chart order, each with the
   * place the chart gave it; null before the first read answered.
   */
  readonly chart: readonly MadeForYouChartEntry<Y>[] | null;
  readonly chartCopies: MadeForYouChartCopies<S>;
}

/** A playlist as the rules leave it: its songs in its order. */
export interface MadeForYouPlaylist<S, Y = MadeForYouStream> {
  readonly id: MadeForYouId;
  /** "loading": a playlist from the network opened before its first answer. */
  readonly status: "ready" | "loading";
  readonly songs: readonly MadeForYouEntry<S, Y>[];
}

const ARRIVED_DAYS = 30;
const FORGOTTEN_MONTHS = 6;
/** How many songs Forgotten favorites and Never played hold at most. */
const LIST_LIMIT = 50;
/** The chart places Global top lists. */
const CHART_PLACES = 50;

/** The playlists that exist only while YT Music is on. */
const NEEDS_YT_MUSIC: readonly MadeForYouId[] = ["global-top"];

/**
 * Whether [id] exists only while YT Music is on (Global top): left out of
 * Home, Playlists and the car while it's off, and greyed in the switches card.
 */
export const madeForYouNeedsYtMusic = (id: MadeForYouId): boolean => NEEDS_YT_MUSIC.includes(id);

/** Newest added first, then the id: every order's last tie-break. */
const byAdded = (a: MadeForYouSong, b: MadeForYouSong): number =>
  b.addedAt - a.addedAt || a.id - b.id;

const library = <S, Y>(track: S): MadeForYouTrack<S, Y> => ({ source: "library", track });

/**
 * Where Just arrived starts at [now]: local midnight of today minus 30
 * calendar days, so the list moves on at midnight, daylight saving or not.
 */
export const justArrivedFrom = (now: number): number => {
  const today = new Date(now);
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() - ARRIVED_DAYS).getTime();
};

/** Local midnight of [now]'s day: the day Never played's pick and seed belong to. */
export const madeForYouToday = (now: number): number => {
  const today = new Date(now);
  return new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
};

/**
 * Where Forgotten favorites' activity must end at [now]: local midnight after
 * the day 6 calendar months before today (a day that month lacks becomes its
 * last day: 31 Aug gives 28 Feb), so a song last played or starred that day or
 * earlier is forgotten, and the list moves on at midnight.
 */
export const forgottenFavoritesBefore = (now: number): number => {
  const today = new Date(now);
  const month = today.getMonth() - FORGOTTEN_MONTHS;
  const lastDay = new Date(today.getFullYear(), month + 1, 0).getDate();
  return new Date(today.getFullYear(), month, Math.min(today.getDate(), lastDay) + 1).getTime();
};

/** A song's last activity, for Forgotten favorites: its latest counted play, else its star. */
const lastActivity = (song: MadeForYouListening): number | null =>
  song.lastCountedAt ?? song.starredAt;

/**
 * Forgotten favorites: the favorites whose last activity was 6 calendar
 * months ago or more (yesterday's never-played favorite isn't forgotten),
 * oldest activity first, up to 50.
 */
const forgottenPick = (
  inputs: Pick<MadeForYouInputs<MadeForYouSong>, "now" | "listening" | "disliked">,
): MadeForYouListening[] => {
  const before = forgottenFavoritesBefore(inputs.now);
  return (
    inputs.listening
      .flatMap((song) => {
        const last = lastActivity(song);
        return song.starredAt === null || last === null || last >= before || inputs.disliked(song)
          ? []
          : [{ song, last }];
      })
      // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; Hermes lacks toSorted
      .sort((a, b) => a.last - b.last || byAdded(a.song, b.song))
      .slice(0, LIST_LIMIT)
      .map(({ song }) => song)
  );
};

/** A string's hash, an unsigned 32-bit number (FNV-1a): Never played's daily draw. */
const hash = (text: string): number => {
  let value = 0x81_1c_9d_c5;
  for (let index = 0; index < text.length; index++) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 0x01_00_01_93);
  }
  return value >>> 0;
};

/** [ms]'s local day as `2026-12-19`, the same on every phone: Never played's seed. */
const daySeed = (ms: number): string => {
  const date = new Date(ms);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
};

/**
 * Never played: songs with no counted play before today (one first played
 * today stays until tomorrow). Each day's pick scores every candidate
 * `hash(seed + recording key)`, the seed being the local day, and keeps the
 * 50 lowest in that order: the same all day, the same on two phones with the
 * same Library, and a song added mid-day swaps at most one.
 */
const neverPlayedPick = (
  inputs: Pick<MadeForYouInputs<MadeForYouSong>, "now" | "listening" | "disliked">,
): MadeForYouListening[] => {
  const today = madeForYouToday(inputs.now);
  const seed = daySeed(inputs.now);
  return (
    inputs.listening
      .filter(
        (song) =>
          (song.lastCountedAt === null ||
            (song.lastCountedAt >= today && !song.countedBeforeToday)) &&
          !inputs.disliked(song),
      )
      .map((song) => ({ song, score: hash(seed + (song.recordingKey ?? `#${song.id}`)) }))
      // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; Hermes lacks toSorted
      .sort((a, b) => a.score - b.score || byAdded(a.song, b.song))
      .slice(0, LIST_LIMIT)
      .map(({ song }) => song)
  );
};

/**
 * The Library songs whose full rows Forgotten favorites and Never played need
 * at [inputs.now], by id: at most 100, whatever the Library's size.
 */
export const madeForYouSongsToRead = (
  inputs: Pick<MadeForYouInputs<MadeForYouSong>, "now" | "listening" | "disliked">,
): number[] => [
  ...new Set([...forgottenPick(inputs), ...neverPlayedPick(inputs)].map((song) => song.id)),
];

/** [picked]'s full rows in its order; one not read yet is left out. */
const withRows = <S extends MadeForYouSong, Y>(
  picked: readonly MadeForYouListening[],
  rows: ReadonlyMap<number, S>,
): MadeForYouTrack<S, Y>[] =>
  picked.flatMap((song) => {
    const row = rows.get(song.id);
    return row === undefined ? [] : [library<S, Y>(row)];
  });

/**
 * Global top: the chart's places 1 to 50 in its order, each with its place. A
 * row the Library has is the Library's song (the song downloaded from its
 * video first, else the same recording), so it plays the file. A disliked one
 * leaves without a stand-in: the others keep their places.
 */
const globalTop = <S extends MadeForYouSong, Y extends MadeForYouStream>(
  inputs: MadeForYouInputs<S, Y>,
): MadeForYouPlaylist<S, Y> => {
  if (inputs.chart === null) return { id: "global-top", status: "loading", songs: [] };
  const { byVideo, byRecording } = inputs.chartCopies;
  const songs = inputs.chart.flatMap(({ position, song }): MadeForYouEntry<S, Y>[] => {
    if (position > CHART_PLACES || inputs.dislikedVideo(song.videoId)) return [];
    const copy = byVideo.get(song.videoId) ?? byRecording.get(song.videoId);
    if (copy === undefined) return [{ source: "stream", song, position }];
    return inputs.disliked(copy) ? [] : [{ source: "library", track: copy, position }];
  });
  return { id: "global-top", status: "ready", songs };
};

/** Just arrived: the Library songs added in the last 30 days, newest first, no limit. */
const justArrived = <S extends MadeForYouSong, Y>(
  inputs: MadeForYouInputs<S, MadeForYouStream>,
): MadeForYouPlaylist<S, Y> => {
  const from = justArrivedFrom(inputs.now);
  const songs = inputs.arrived
    .filter((song) => song.addedAt >= from && !inputs.disliked(song))
    // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; Hermes lacks toSorted
    .sort(byAdded)
    .map((song) => library<S, Y>(song));
  return { id: "just-arrived", status: "ready", songs };
};

/**
 * Every playlist of Made for you at [inputs.now], in Home's order, songs or
 * none. Global top is left out while YT Music is off.
 */
export const madeForYouPlaylists = <S extends MadeForYouSong, Y extends MadeForYouStream>(
  inputs: MadeForYouInputs<S, Y>,
): MadeForYouPlaylist<S, Y>[] => [
  ...(inputs.ytMusic ? [globalTop(inputs)] : []),
  {
    id: "forgotten-favorites",
    status: "ready",
    songs: withRows<S, Y>(forgottenPick(inputs), inputs.rows),
  },
  justArrived<S, Y>(inputs),
  {
    id: "never-played",
    status: "ready",
    songs: withRows<S, Y>(neverPlayedPick(inputs), inputs.rows),
  },
];

/**
 * Home's Made for you: a card for each playlist with songs, in Home's order.
 * Global top joins once its first read answered. Empty when none has songs,
 * and then Home leaves the section out.
 */
export const madeForYouHomeCards = <S, Y>(
  playlists: readonly MadeForYouPlaylist<S, Y>[],
): MadeForYouPlaylist<S, Y>[] =>
  playlists.filter((playlist) => playlist.status === "ready" && playlist.songs.length > 0);

/** [id]'s name, in [strings]' language ("Just arrived"). */
export const madeForYouName = (id: MadeForYouId, strings: Catalogue): string =>
  strings.madeForYou.names[NAME_KEYS[id]];

/** The one line under a playlist's name on its page: where its songs come from. */
export const madeForYouSummary = (id: MadeForYouId, strings: Catalogue): string =>
  strings.madeForYou.summary[NAME_KEYS[id]];

/** Why a playlist is empty, in one sentence. */
export const madeForYouEmpty = (id: MadeForYouId, strings: Catalogue): string =>
  strings.madeForYou.empty[NAME_KEYS[id]];

/** Each id's key in the catalogue's `madeForYou` texts. */
const NAME_KEYS: Readonly<
  Record<MadeForYouId, "globalTop" | "forgottenFavorites" | "justArrived" | "neverPlayed">
> = {
  "global-top": "globalTop",
  "forgotten-favorites": "forgottenFavorites",
  "just-arrived": "justArrived",
  "never-played": "neverPlayed",
};
