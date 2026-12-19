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
export type MadeForYouId = "just-arrived";

/** Every playlist of Made for you, in Home's order. */
const MADE_FOR_YOU_IDS: readonly MadeForYouId[] = ["just-arrived"];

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

/** What the rules read: the app gathers them in one pass. */
export interface MadeForYouInputs<S extends MadeForYouSong> {
  readonly now: number;
  /**
   * The Library songs added from `justArrivedFrom(now)` on. Older songs may be
   * among them: the rule leaves them out.
   */
  readonly arrived: readonly S[];
  /** Whether the owner dislikes [song]: a disliked song is in none of them. */
  readonly disliked: (song: S) => boolean;
}

/** A playlist as the rules leave it: its songs in its order. */
export interface MadeForYouPlaylist<S, Y = never> {
  readonly id: MadeForYouId;
  readonly songs: readonly MadeForYouTrack<S, Y>[];
}

const ARRIVED_DAYS = 30;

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

/** Just arrived: the Library songs added in the last 30 days, newest first, no limit. */
const justArrived = <S extends MadeForYouSong, Y>(
  inputs: MadeForYouInputs<S>,
): MadeForYouPlaylist<S, Y> => {
  const from = justArrivedFrom(inputs.now);
  const songs = inputs.arrived
    .filter((song) => song.addedAt >= from && !inputs.disliked(song))
    // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; Hermes lacks toSorted
    .sort(byAdded)
    .map((song) => library<S, Y>(song));
  return { id: "just-arrived", songs };
};

/** Every playlist of Made for you at [inputs.now], in Home's order, songs or none. */
export const madeForYouPlaylists = <S extends MadeForYouSong, Y = never>(
  inputs: MadeForYouInputs<S>,
): MadeForYouPlaylist<S, Y>[] => [justArrived<S, Y>(inputs)];

/**
 * Home's Made for you: a card for each playlist with songs, in Home's order.
 * Empty when none has songs, and then Home leaves the section out.
 */
export const madeForYouHomeCards = <S, Y>(
  playlists: readonly MadeForYouPlaylist<S, Y>[],
): MadeForYouPlaylist<S, Y>[] => playlists.filter((playlist) => playlist.songs.length > 0);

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
const NAME_KEYS: Readonly<Record<MadeForYouId, "justArrived">> = {
  "just-arrived": "justArrived",
};
