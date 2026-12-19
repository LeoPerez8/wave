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
export type MadeForYouId = "global-top" | "just-arrived";

/** Every playlist of Made for you, in Home's order. */
const MADE_FOR_YOU_IDS: readonly MadeForYouId[] = ["global-top", "just-arrived"];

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
  /** Whether the owner dislikes [song]: a disliked song is in none of them. */
  readonly disliked: (song: S) => boolean;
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
  justArrived<S, Y>(inputs),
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
const NAME_KEYS: Readonly<Record<MadeForYouId, "globalTop" | "justArrived">> = {
  "global-top": "globalTop",
  "just-arrived": "justArrived",
};
