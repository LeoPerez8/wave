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
import type { FollowRelease, ReleaseSong, ReleaseType } from "./followedArtists.ts";
import { formatDateParts } from "./formatting.ts";
import { inYourOrbitWindow } from "./inYourOrbit.ts";
import type { AppLanguage } from "./localisation.ts";
import type { PlayContext } from "./playEvents.ts";
import { rankEntityPlays, type EntityPlayTotals, type StatsWindow } from "./stats.ts";
import { recordingMatchTitle } from "./ytMusic.ts";

/**
 * A playlist of Made for you, by its fixed id. The ids are what a choice to
 * show one in Playlists will keep, so they never change.
 */
export type MadeForYouId = "releases-for-you" | "just-arrived";

/** Every playlist of Made for you, in Home's order. */
const MADE_FOR_YOU_IDS: readonly MadeForYouId[] = ["releases-for-you", "just-arrived"];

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

/** A song of a release, with the title that tells it from the release's others. */
export interface MadeForYouReleaseSong<T> {
  readonly title: string;
  readonly song: T;
}

/**
 * A release of an artist New releases for you looks at, as the release lookup
 * (`@wave/client`'s `artistReleasesLookup`) kept it: its songs in album order,
 * the Library album's when the Library has it, YT Music's album's when it was
 * matched there.
 */
export interface MadeForYouRelease<S, Y> {
  readonly key: string;
  /** Its artist's follow key: a song is the same song on two releases of one artist. */
  readonly artistKey: string;
  readonly type: ReleaseType;
  /** Its release day as Deezer gives it, `2026-12-12`; any other shape is left out. */
  readonly releaseDate: string;
  /** The Library album's songs, in album order; null when the Library lacks it. */
  readonly library: readonly MadeForYouReleaseSong<S>[] | null;
  /** YT Music's album's songs, in album order; null when not found there. */
  readonly ytMusic: readonly MadeForYouReleaseSong<Y>[] | null;
}

/** What the last release lookup kept for New releases for you. */
export interface MadeForYouReleases<S, Y> {
  readonly releases: readonly MadeForYouRelease<S, Y>[];
  /** The keys of the releases hidden in the follow feed: they stay out here too. */
  readonly hidden: readonly string[];
}

/** What the rules read: the app gathers them in one pass. */
export interface MadeForYouInputs<S extends MadeForYouSong, Y = never> {
  readonly now: number;
  /**
   * The Library songs added from `justArrivedFrom(now)` on. Older songs may be
   * among them: the rule leaves them out.
   */
  readonly arrived: readonly S[];
  /** Whether the owner dislikes [song]: a disliked song is in none of them. */
  readonly disliked: (song: S) => boolean;
  /** Whether the owner dislikes the YT Music song [song]. */
  readonly dislikedStream: (song: Y) => boolean;
  /** YouTube Music's switch: off, nothing streams, so a release the Library lacks is left out. */
  readonly ytMusic: boolean;
  /** New releases for you's releases; null before the release lookup first answered. */
  readonly releases: MadeForYouReleases<S, Y> | null;
}

/** New releases for you: the release a song belongs to; each release's first song carries its line. */
export interface MadeForYouReleaseMark {
  readonly key: string;
  readonly type: ReleaseType;
  /** Its release day's local midnight. */
  readonly releasedAt: number;
  readonly first: boolean;
}

/** One song of a playlist, with what its row shows besides the song. */
export type MadeForYouEntry<S, Y> = MadeForYouTrack<S, Y> & {
  readonly release?: MadeForYouReleaseMark;
};

/** A playlist as the rules leave it: its songs in its order. */
export interface MadeForYouPlaylist<S, Y = never> {
  readonly id: MadeForYouId;
  /** "loading": one that reads the network, before its first answer (no songs then). */
  readonly status: "ready" | "loading";
  readonly songs: readonly MadeForYouEntry<S, Y>[];
}

const ARRIVED_DAYS = 30;
const RELEASE_DAYS = 30;
const LIST_LIMIT = 50;
const DAY = 86_400_000;

/** Newest added first, then the id: every order's last tie-break. */
const byAdded = (a: MadeForYouSong, b: MadeForYouSong): number =>
  b.addedAt - a.addedAt || a.id - b.id;

const library = <S, Y>(track: S): MadeForYouTrack<S, Y> => ({ source: "library", track });

/** Local midnight [days] days before [now]'s day: daylight saving moves nothing. */
const localDayStart = (now: number, days = 0): number => {
  const today = new Date(now);
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() - days).getTime();
};

/**
 * Where Just arrived starts at [now]: local midnight of today minus 30
 * calendar days, so the list moves on at midnight, daylight saving or not.
 */
export const justArrivedFrom = (now: number): number => localDayStart(now, ARRIVED_DAYS);

/** Just arrived: the Library songs added in the last 30 days, newest first, no limit. */
const justArrived = <S extends MadeForYouSong, Y>(
  inputs: MadeForYouInputs<S, Y>,
): MadeForYouPlaylist<S, Y> => {
  const from = justArrivedFrom(inputs.now);
  const songs = inputs.arrived
    .filter((song) => song.addedAt >= from && !inputs.disliked(song))
    // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; Hermes lacks toSorted
    .sort(byAdded)
    .map((song) => library<S, Y>(song));
  return { id: "just-arrived", status: "ready", songs };
};

/** How many artists New releases for you looks at. */
export const RELEASES_FOR_YOU_ARTISTS = 20;

/** The plays New releases for you ranks its artists by at [now]: In your orbit's 14 days. */
export const releasesForYouWindow = (now: number): StatsWindow => inYourOrbitWindow(now);

/**
 * New releases for you's artists, of each artist's [totals] over
 * `releasesForYouWindow` (every credited artist, streamed plays included, as
 * Stats credits them): the 20 with the most counted plays; ties go to more
 * time listened, then the latest play, then the name.
 */
export const releasesForYouArtists = <A extends EntityPlayTotals>(totals: readonly A[]): A[] =>
  rankEntityPlays(totals, RELEASES_FOR_YOU_ARTISTS);

/**
 * Whether New releases for you's lookup is due at [now], after the last one at
 * [lastRunAt] (null before the first): once 24 hours have passed, or the clock
 * went back. Each run ranks its artists again, so they change once a day.
 */
export const releasesForYouDue = (lastRunAt: number | null, now: number): boolean =>
  lastRunAt === null || now - lastRunAt >= DAY || now < lastRunAt;

/**
 * What New releases for you keeps on the phone, unsynced, from its last
 * lookup: when it ran, the releases it gave (`artistReleasesLookup`'s, every
 * artist's together) and the follow feed's hidden releases then.
 */
export interface KeptReleasesForYou {
  readonly ranAt: number;
  readonly releases: readonly FollowRelease[];
  readonly hidden: readonly string[];
}

const KEPT_RELEASES_VERSION = 1;

const isString = (value: unknown): value is string => typeof value === "string";
const isStringOrNull = (value: unknown): value is string | null =>
  value === null || isString(value);
const isNumberOrNull = (value: unknown): value is number | null =>
  value === null || typeof value === "number";
const isStrings = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every(isString);

const isReleaseSong = (value: unknown): value is ReleaseSong => {
  if (typeof value !== "object" || value === null) return false;
  const song = value as Record<string, unknown>;
  return (
    isString(song.videoId) &&
    isString(song.title) &&
    isStrings(song.artists) &&
    isNumberOrNull(song.durationMs) &&
    isStringOrNull(song.artworkUrl)
  );
};

/** Whether [value] is a release as the lookup gives it, with what the page reads. */
const isKeptRelease = (value: unknown): value is FollowRelease => {
  if (typeof value !== "object" || value === null) return false;
  const release = value as Record<string, unknown>;
  return (
    isString(release.key) &&
    isString(release.artistKey) &&
    isString(release.title) &&
    (release.type === "single" || release.type === "ep" || release.type === "album") &&
    isString(release.releaseDate) &&
    isStringOrNull(release.artworkUrl) &&
    typeof release.explicit === "boolean" &&
    isStringOrNull(release.browseId) &&
    isStrings(release.videoIds) &&
    isStrings(release.recordingKeys) &&
    (release.songs === undefined ||
      (Array.isArray(release.songs) && release.songs.every(isReleaseSong))) &&
    (release.libraryAlbumId === undefined || isNumberOrNull(release.libraryAlbumId))
  );
};

/** The kept lookup from what [storedKeptReleasesForYou] stored; null for nothing or anything else. */
export const parseKeptReleasesForYou = (stored: string | null): KeptReleasesForYou | null => {
  if (stored === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const kept = value as Record<string, unknown>;
  if (
    kept.version !== KEPT_RELEASES_VERSION ||
    typeof kept.ranAt !== "number" ||
    !Array.isArray(kept.releases) ||
    !isStrings(kept.hidden)
  )
    return null;
  return { ranAt: kept.ranAt, releases: kept.releases.filter(isKeptRelease), hidden: kept.hidden };
};

/** What to store for [kept] (`parseKeptReleasesForYou` reads it back); null for nothing. */
export const storedKeptReleasesForYou = (kept: KeptReleasesForYou | null): string | null =>
  kept === null ? null : JSON.stringify({ version: KEPT_RELEASES_VERSION, ...kept });

/** A release day `2026-12-12` as its local midnight; null for any other shape. */
const releaseDay = (date: string): number | null => {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(date);
  if (parts === null) return null;
  return new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])).getTime();
};

/**
 * New releases for you: the releases out from local midnight 30 days ago to
 * today, not hidden in the follow feed, newest first (tie: the key), each
 * one's songs in album order, up to 50 songs. A release the Library has plays
 * its files; else YT Music's songs, with YT Music on; else it's left out. A
 * song on a single and on its later album goes in once, under the newer. A
 * played song stays; a disliked one doesn't.
 */
const releasesForYou = <S extends MadeForYouSong, Y>(
  inputs: MadeForYouInputs<S, Y>,
): MadeForYouPlaylist<S, Y> => {
  if (inputs.releases === null) return { id: "releases-for-you", status: "loading", songs: [] };
  const from = localDayStart(inputs.now, RELEASE_DAYS);
  const today = localDayStart(inputs.now);
  const hidden = new Set(inputs.releases.hidden);
  const dated = inputs.releases.releases
    .flatMap((release) => {
      const releasedAt = releaseDay(release.releaseDate);
      return releasedAt === null ||
        releasedAt < from ||
        releasedAt > today ||
        hidden.has(release.key)
        ? []
        : [{ release, releasedAt }];
    })
    // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; Hermes lacks toSorted
    .sort((a, b) => b.releasedAt - a.releasedAt || a.release.key.localeCompare(b.release.key));
  const seen = new Set<string>();
  const songs: MadeForYouEntry<S, Y>[] = [];
  for (const { release, releasedAt } of dated) {
    const tracks: readonly MadeForYouReleaseSong<MadeForYouTrack<S, Y>>[] =
      release.library !== null && release.library.length > 0
        ? release.library.map(({ title, song }) => ({ title, song: library<S, Y>(song) }))
        : inputs.ytMusic && release.ytMusic !== null
          ? release.ytMusic.map(({ title, song }) => ({
              title,
              song: { source: "stream", song } as const,
            }))
          : [];
    let first = true;
    for (const { title, song } of tracks) {
      if (songs.length >= LIST_LIMIT) break;
      const key = `${release.artistKey}\u001f${recordingMatchTitle(title)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const disliked =
        song.source === "library" ? inputs.disliked(song.track) : inputs.dislikedStream(song.song);
      if (disliked) continue;
      songs.push({ ...song, release: { key: release.key, type: release.type, releasedAt, first } });
      first = false;
    }
  }
  return { id: "releases-for-you", status: "ready", songs };
};

/** Every playlist of Made for you at [inputs.now], in Home's order, songs or none. */
export const madeForYouPlaylists = <S extends MadeForYouSong, Y = never>(
  inputs: MadeForYouInputs<S, Y>,
): MadeForYouPlaylist<S, Y>[] => [releasesForYou(inputs), justArrived<S, Y>(inputs)];

/**
 * Home's Made for you: a card for each playlist with songs, in Home's order.
 * One that reads the network joins once its first answer came. Empty when
 * none has songs, and then Home leaves the section out.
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

/** A release's line before its songs on New releases for you's page: "Single · 12 Dec". */
export const madeForYouReleaseLine = (
  release: Pick<MadeForYouReleaseMark, "type" | "releasedAt">,
  strings: Catalogue,
  language: AppLanguage,
): string => {
  const parts = formatDateParts(language, release.releasedAt, { day: "numeric", month: "short" });
  return strings.madeForYou.releaseLine(
    release.type,
    Number(parts.day),
    (parts.month ?? "").replace(/\.$/u, ""),
  );
};

/** Each id's key in the catalogue's `madeForYou` texts. */
const NAME_KEYS: Readonly<Record<MadeForYouId, "releasesForYou" | "justArrived">> = {
  "releases-for-you": "releasesForYou",
  "just-arrived": "justArrived",
};
