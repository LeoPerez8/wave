/**
 * Made for you (phase 1 of smart playlists): six fixed playlists Wave builds
 * on the phone from the Library, counted plays and, for two of them, YouTube
 * Music. Nothing is created, edited or deleted: each one exists, shows on
 * Home's Made for you section and, when the owner switches it on, in
 * Playlists and Android Auto.
 *
 * Everything here is pure: the app reads the inputs and draws the result.
 */

import type { Catalogue } from "./catalogueEn.ts";
import { formatDateParts } from "./formatting.ts";
import type { AppLanguage } from "./localisation.ts";

const DAY = 24 * 60 * 60 * 1000;

/** A Throwbacks step: months or years before today. */
export interface ThrowbackStep {
  readonly unit: "month" | "year";
  readonly count: number;
}

/** A playlist of Made for you, by its fixed id (what `settings.smartPlaylistsShown` keeps). */
export type MadeForYouId =
  | `throwback-${number}${"m" | "y"}`
  | "releases-for-you"
  | "global-top"
  | "forgotten-favorites"
  | "just-arrived"
  | "never-played";

/** The fixed playlists after Throwbacks' steps, in Home's order. */
export const MADE_FOR_YOU_FIXED: readonly Exclude<MadeForYouId, `throwback-${string}`>[] = [
  "releases-for-you",
  "global-top",
  "forgotten-favorites",
  "just-arrived",
  "never-played",
];

/** The setting that keeps which ones show in Playlists, in the order they were switched on. */
export const SMART_PLAYLISTS_SHOWN_SETTING = "settings.smartPlaylistsShown";

/** The shown ids from what's stored; unknown ids survive, so a newer Wave's choices aren't lost. */
export const parseSmartPlaylistsShown = (stored: string | null): readonly string[] => {
  if (stored === null) return [];
  try {
    const value: unknown = JSON.parse(stored);
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
};

/** [shown] with [id] switched [on]: switched on goes last, off leaves the rest in place. */
export const switchSmartPlaylist = (
  shown: readonly string[],
  id: string,
  on: boolean,
): readonly string[] => {
  const without = shown.filter((other) => other !== id);
  return on ? [...without, id] : without;
};

/** Throwbacks' id for [step]. */
export const throwbackId = (step: ThrowbackStep): MadeForYouId =>
  `throwback-${step.count}${step.unit === "month" ? "m" : "y"}`;

/** The step of a Throwbacks id, or null for another id. */
export const throwbackStepOf = (id: string): ThrowbackStep | null => {
  const match = /^throwback-(\d+)([my])$/.exec(id);
  if (match === null) return null;
  return { unit: match[2] === "m" ? "month" : "year", count: Number(match[1]) };
};

/** A Throwbacks step's week: local midnight three days before its centre to four after (exclusive). */
export interface ThrowbackWindow {
  readonly id: MadeForYouId;
  readonly step: ThrowbackStep;
  readonly start: number;
  readonly end: number;
}

/** Today minus [step] on the calendar; a day the month lacks becomes its last (31 Mar − 1 month = 28/29 Feb). */
const centreOf = (now: number, step: ThrowbackStep): Date => {
  const today = new Date(now);
  const months = step.unit === "month" ? step.count : step.count * 12;
  const target = new Date(today.getFullYear(), today.getMonth() - months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return new Date(target.getFullYear(), target.getMonth(), Math.min(today.getDate(), lastDay));
};

const localMidnight = (date: Date, days: number): number =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime();

/** [step]'s week at [now]: seven calendar days, daylight saving or not. */
export const throwbackWindow = (now: number, step: ThrowbackStep): ThrowbackWindow => {
  const centre = centreOf(now, step);
  return {
    id: throwbackId(step),
    step,
    start: localMidnight(centre, -3),
    end: localMidnight(centre, 4),
  };
};

/**
 * Throwbacks' weeks at [now], newest first: 1, 3 and 6 months, then 1, 2, 3…
 * years, while the week ends after the oldest counted play ([oldestPlayAt];
 * null with none, so no step).
 */
export const throwbackWindows = (now: number, oldestPlayAt: number | null): ThrowbackWindow[] => {
  if (oldestPlayAt === null) return [];
  const steps: ThrowbackStep[] = [
    { unit: "month", count: 1 },
    { unit: "month", count: 3 },
    { unit: "month", count: 6 },
  ];
  for (let years = 1; years <= 50; years++) steps.push({ unit: "year", count: years });
  return steps
    .map((step) => throwbackWindow(now, step))
    .filter((window) => window.end > oldestPlayAt);
};

/** A song the rules read: a Library song's id and when it entered the Library. */
export interface MadeForYouSong {
  readonly id: number;
  readonly addedAt: number;
}

/** A counted play inside a Throwbacks week: month steps count Wave's own, year steps imported too. */
export interface ThrowbackPlay {
  readonly id: number;
  readonly at: number;
  readonly imported: boolean;
}

/** A release of New releases for you as the release lookup kept it, its songs in album order. */
export interface MadeForYouRelease<S, Y> {
  readonly key: string;
  readonly type: "single" | "ep" | "album";
  /** Its release day, local midnight. */
  readonly releasedAt: number;
  readonly songs: readonly MadeForYouTrack<S, Y>[];
}

/** A Library song, or a YouTube Music song the Library lacks. */
export type MadeForYouTrack<S, Y> =
  | { readonly source: "library"; readonly track: S }
  | { readonly source: "stream"; readonly song: Y };

/** One song of a playlist, with what its row shows besides the song. */
export type MadeForYouEntry<S, Y> = MadeForYouTrack<S, Y> & {
  /** Throwbacks: its counted plays that week ("9×"). */
  readonly plays?: number;
  /** Global top: its place on the chart. */
  readonly position?: number;
  /** New releases for you: the release it belongs to; the first song of each carries its line. */
  readonly release?: {
    readonly key: string;
    readonly type: "single" | "ep" | "album";
    readonly releasedAt: number;
    readonly first: boolean;
  };
};

/** What the rules read: the app gathers them in one pass. */
export interface MadeForYouInputs<S extends MadeForYouSong, Y> {
  readonly now: number;
  readonly songs: readonly S[];
  /** Each Library song's latest counted play (those with any). */
  readonly lastCountedAt: ReadonlyMap<number, number>;
  /** Each starred Library song's star date. */
  readonly favorites: ReadonlyMap<number, number>;
  readonly disliked: (song: MadeForYouTrack<S, Y>) => boolean;
  /** The oldest counted play, for Throwbacks' steps; null with none. */
  readonly oldestPlayAt: number | null;
  /** The counted plays in each Throwbacks week, by its id. */
  readonly throwbackPlays: ReadonlyMap<string, readonly ThrowbackPlay[]>;
  /** The kept releases, null before the first lookup answered. */
  readonly releases: readonly MadeForYouRelease<S, Y>[] | null;
  /** The kept Global chart in chart order, null before the first read answered. */
  readonly chart: readonly MadeForYouTrack<S, Y>[] | null;
  readonly ytMusic: boolean;
}

/** A playlist as the rules leave it. */
export interface MadeForYouPlaylist<S, Y> {
  readonly id: MadeForYouId;
  /** Throwbacks' week, for its line and its empty sentence. */
  readonly window?: ThrowbackWindow;
  /** "loading": a network playlist read before its first answer. */
  readonly status: "ready" | "loading";
  readonly songs: readonly MadeForYouEntry<S, Y>[];
}

const THROWBACK_LIMIT = 25;
const LIST_LIMIT = 50;
/** A Throwbacks step reaches Home with this many songs. */
export const THROWBACK_MINIMUM = 5;
const RELEASE_DAYS = 30;
const ARRIVED_DAYS = 30;
const FORGOTTEN_MONTHS = 6;

/** Newest added first, then the id: every order's last tie-break. */
const byAdded = <S extends MadeForYouSong>(a: S, b: S): number =>
  b.addedAt - a.addedAt || a.id - b.id;

const library = <S, Y>(track: S): MadeForYouTrack<S, Y> => ({ source: "library", track });

/** A string's hash, as an unsigned 32-bit number (FNV-1a): Never played's daily draw. */
const hash = (text: string): number => {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 0x01000193);
  }
  return value >>> 0;
};

/** The local day of [ms], as `2026-12-17`: Never played's seed. */
const dayKey = (ms: number): string => {
  const date = new Date(ms);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
};

const throwback = <S extends MadeForYouSong, Y>(
  inputs: MadeForYouInputs<S, Y>,
  window: ThrowbackWindow,
): MadeForYouPlaylist<S, Y> => {
  const byId = new Map(inputs.songs.map((song) => [song.id, song]));
  const tally = new Map<number, { plays: number; latest: number }>();
  for (const play of inputs.throwbackPlays.get(window.id) ?? []) {
    if (play.at < window.start || play.at >= window.end) continue;
    // Month steps count only Wave's own plays; BlackPlayer's dates are estimates.
    if (play.imported && window.step.unit === "month") continue;
    const seen = tally.get(play.id) ?? { plays: 0, latest: 0 };
    tally.set(play.id, { plays: seen.plays + 1, latest: Math.max(seen.latest, play.at) });
  }
  const songs = [...tally]
    .flatMap(([id, count]) => {
      const song = byId.get(id);
      return song === undefined || inputs.disliked(library(song)) ? [] : [{ song, ...count }];
    })
    .sort((a, b) => b.plays - a.plays || b.latest - a.latest || byAdded(a.song, b.song))
    .slice(0, THROWBACK_LIMIT)
    .map(({ song, plays }) => ({ ...library<S, Y>(song), plays }));
  return { id: window.id, window, status: "ready", songs };
};

const releasesForYou = <S extends MadeForYouSong, Y>(
  inputs: MadeForYouInputs<S, Y>,
  songKey: (song: MadeForYouTrack<S, Y>) => string,
): MadeForYouPlaylist<S, Y> => {
  if (inputs.releases === null) return { id: "releases-for-you", status: "loading", songs: [] };
  const from = inputs.now - RELEASE_DAYS * DAY;
  const seen = new Set<string>();
  const songs: MadeForYouEntry<S, Y>[] = [];
  const releases = inputs.releases
    .filter((release) => release.releasedAt >= from && release.releasedAt <= inputs.now)
    .toSorted((a, b) => b.releasedAt - a.releasedAt || a.key.localeCompare(b.key));
  for (const release of releases) {
    let first = true;
    for (const song of release.songs) {
      if (songs.length >= LIST_LIMIT) break;
      // Off with YT Music, a release the Library lacks is left out.
      if (song.source === "stream" && !inputs.ytMusic) continue;
      const key = songKey(song);
      if (seen.has(key) || inputs.disliked(song)) continue;
      seen.add(key);
      songs.push({
        ...song,
        release: { key: release.key, type: release.type, releasedAt: release.releasedAt, first },
      });
      first = false;
    }
  }
  return { id: "releases-for-you", status: "ready", songs };
};

const globalTop = <S extends MadeForYouSong, Y>(
  inputs: MadeForYouInputs<S, Y>,
): MadeForYouPlaylist<S, Y> => {
  if (inputs.chart === null) return { id: "global-top", status: "loading", songs: [] };
  // A disliked song leaves without a stand-in: the others keep their chart places.
  const songs = inputs.chart
    .slice(0, LIST_LIMIT)
    .map((song, index) => ({ ...song, position: index + 1 }))
    .filter((song) => !inputs.disliked(song));
  return { id: "global-top", status: "ready", songs };
};

/** [now] minus [months] on the calendar. */
const monthsBefore = (now: number, months: number): number => {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth() - months, date.getDate()).getTime();
};

const forgottenFavorites = <S extends MadeForYouSong, Y>(
  inputs: MadeForYouInputs<S, Y>,
): MadeForYouPlaylist<S, Y> => {
  const before = monthsBefore(inputs.now, FORGOTTEN_MONTHS);
  // Last activity: the latest counted play, or the star for a favorite never played.
  const songs = inputs.songs
    .flatMap((song) => {
      const starredAt = inputs.favorites.get(song.id);
      if (starredAt === undefined || inputs.disliked(library(song))) return [];
      const last = inputs.lastCountedAt.get(song.id) ?? starredAt;
      return last <= before ? [{ song, last }] : [];
    })
    .sort((a, b) => a.last - b.last || byAdded(a.song, b.song))
    .slice(0, LIST_LIMIT)
    .map(({ song }) => library<S, Y>(song));
  return { id: "forgotten-favorites", status: "ready", songs };
};

const justArrived = <S extends MadeForYouSong, Y>(
  inputs: MadeForYouInputs<S, Y>,
): MadeForYouPlaylist<S, Y> => {
  const today = new Date(inputs.now);
  const from = localMidnight(today, -ARRIVED_DAYS);
  const songs = inputs.songs
    .filter((song) => song.addedAt >= from && !inputs.disliked(library(song)))
    .toSorted(byAdded)
    .map((song) => library<S, Y>(song));
  return { id: "just-arrived", status: "ready", songs };
};

const neverPlayed = <S extends MadeForYouSong, Y>(
  inputs: MadeForYouInputs<S, Y>,
  recordingKey: (song: S) => string,
): MadeForYouPlaylist<S, Y> => {
  const seed = dayKey(inputs.now);
  const songs = inputs.songs
    .filter((song) => !inputs.lastCountedAt.has(song.id) && !inputs.disliked(library(song)))
    .map((song) => ({ song, score: hash(seed + recordingKey(song)) }))
    .sort((a, b) => a.score - b.score || a.song.id - b.song.id)
    .slice(0, LIST_LIMIT)
    .map(({ song }) => library<S, Y>(song));
  return { id: "never-played", status: "ready", songs };
};

/**
 * Every playlist of Made for you that exists at [inputs.now], in Home's
 * order: Throwbacks' steps (newest first), New releases for you, Global top
 * (left out with YT Music off), Forgotten favorites, Just arrived, Never
 * played. Throwbacks has a step only for weeks with 5 songs or more, unless
 * the step is in [shown] (switched on in Playlists), which keeps it.
 */
export const madeForYouPlaylists = <S extends MadeForYouSong, Y>(
  inputs: MadeForYouInputs<S, Y>,
  ways: {
    readonly songKey: (song: MadeForYouTrack<S, Y>) => string;
    readonly recordingKey: (song: S) => string;
    readonly shown: readonly string[];
  },
): MadeForYouPlaylist<S, Y>[] => {
  const throwbacks = throwbackWindows(inputs.now, inputs.oldestPlayAt)
    .map((window) => throwback(inputs, window))
    .filter(
      (playlist) => playlist.songs.length >= THROWBACK_MINIMUM || ways.shown.includes(playlist.id),
    );
  return [
    ...throwbacks,
    releasesForYou(inputs, ways.songKey),
    ...(inputs.ytMusic ? [globalTop(inputs)] : []),
    forgottenFavorites(inputs),
    justArrived(inputs),
    neverPlayed(inputs, ways.recordingKey),
  ];
};

/**
 * Home's Made for you: one card per playlist with songs. New releases for
 * you and Global top join once their first answer came; a Throwbacks step
 * needs its 5 songs here even when switched on.
 */
export const madeForYouHomeCards = <S, Y>(
  playlists: readonly MadeForYouPlaylist<S, Y>[],
): MadeForYouPlaylist<S, Y>[] =>
  playlists.filter(
    (playlist) =>
      playlist.status === "ready" &&
      playlist.songs.length > 0 &&
      (playlist.window === undefined || playlist.songs.length >= THROWBACK_MINIMUM),
  );

/**
 * Playlists' smart playlists: those switched on that exist now, in Home's
 * order, before the owner's own playlists whatever the sort.
 */
export const madeForYouInPlaylists = <S, Y>(
  playlists: readonly MadeForYouPlaylist<S, Y>[],
  shown: readonly string[],
): MadeForYouPlaylist<S, Y>[] => playlists.filter((playlist) => shown.includes(playlist.id));

/** [id]'s name, in [strings]' language ("Throwbacks · 1 year ago"). */
export const madeForYouName = (id: string, strings: Catalogue): string => {
  const text = strings.madeForYou.names;
  const step = throwbackStepOf(id);
  if (step !== null) return text.throwback(step.unit, step.count);
  switch (id as MadeForYouId) {
    case "releases-for-you":
      return text.releasesForYou;
    case "global-top":
      return text.globalTop;
    case "forgotten-favorites":
      return text.forgottenFavorites;
    case "just-arrived":
      return text.justArrived;
    default:
      return text.neverPlayed;
  }
};

/** "14–20 Dec 2025": a week's days, the year only when it isn't [now]'s. */
const weekText = (window: ThrowbackWindow, now: number, language: AppLanguage): string => {
  const first = new Date(window.start);
  const last = new Date(window.end - DAY);
  const part = (date: Date) => formatDateParts(language, date, { day: "numeric", month: "short" });
  const month = (date: Date) => (part(date).month ?? "").replace(/\.$/, "");
  const year = last.getFullYear() === new Date(now).getFullYear() ? "" : ` ${last.getFullYear()}`;
  const from =
    first.getMonth() === last.getMonth()
      ? `${first.getDate()}`
      : `${first.getDate()} ${month(first)}`;
  return `${from}–${last.getDate()} ${month(last)}${year}`;
};

/** The line under a playlist's name: where its songs come from and when it changes. */
export const madeForYouSummary = (
  playlist: Pick<MadeForYouPlaylist<unknown, unknown>, "id" | "window">,
  now: number,
  strings: Catalogue,
  language: AppLanguage,
): string => {
  const text = strings.madeForYou.summary;
  if (playlist.window !== undefined)
    return text.throwback(weekText(playlist.window, now, language));
  switch (playlist.id) {
    case "releases-for-you":
      return text.releasesForYou;
    case "global-top":
      return text.globalTop;
    case "forgotten-favorites":
      return text.forgottenFavorites;
    case "just-arrived":
      return text.justArrived;
    default:
      return text.neverPlayed;
  }
};

/** Why a playlist is empty, in one sentence. */
export const madeForYouEmpty = (
  playlist: Pick<MadeForYouPlaylist<unknown, unknown>, "id" | "window">,
  strings: Catalogue,
  language: AppLanguage,
): string => {
  const text = strings.madeForYou.empty;
  if (playlist.window !== undefined) {
    const first = new Date(playlist.window.start);
    const last = new Date(playlist.window.end - DAY);
    const month = (date: Date) =>
      (formatDateParts(language, date, { month: "short" }).month ?? "").replace(/\.$/, "");
    return text.throwback(
      first.getDate(),
      first.getMonth() === last.getMonth() ? null : month(first),
      last.getDate(),
      month(last),
    );
  }
  switch (playlist.id) {
    case "releases-for-you":
      return text.releasesForYou;
    case "global-top":
      return text.globalTop;
    case "forgotten-favorites":
      return text.forgottenFavorites;
    case "just-arrived":
      return text.justArrived;
    default:
      return text.neverPlayed;
  }
};

/** A release's thin line over its songs: "Single · 12 Dec". */
export const madeForYouReleaseLine = (
  release: { readonly type: "single" | "ep" | "album"; readonly releasedAt: number },
  strings: Catalogue,
  language: AppLanguage,
): string => {
  const parts = formatDateParts(language, release.releasedAt, { day: "numeric", month: "short" });
  const month = (parts.month ?? "").replace(/\.$/, "");
  return strings.madeForYou.releaseLine(release.type, `${parts.day ?? ""} ${month}`);
};
