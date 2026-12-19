/**
 * Which smart playlists show in Playlists and Android Auto (spec #2420,
 * decisions 22–26): the owner's choice, by id, in the order they were switched
 * on. It is the only thing about smart playlists that syncs; the songs are
 * worked out on each phone. An id this Wave doesn't know (one a newer Wave
 * added) is kept through every change and never shown.
 *
 * What shows is worked out from the playlists that exist today (Made for
 * you's `madeForYouPlaylists`, in Home's order), so a shown one with no songs
 * today still lists and opens its empty page, and one that isn't here today
 * (a Throwbacks step that left) stays chosen without showing.
 */

/** Where the choice is kept: a synced preference, through the account's `preferences` table. */
export const SMART_PLAYLISTS_SHOWN_SETTING = "settings.smartPlaylistsShown";

/** The smart playlists that play only with YouTube Music on. */
const NEEDS_YOUTUBE_MUSIC: readonly string[] = ["global-top"];

/**
 * Whether the smart playlist [id] needs YouTube Music: with it off, the
 * playlist leaves Playlists and the car, and its switch is greyed ("Needs
 * YouTube Music"), the choice kept for when it's back on. Such a playlist
 * stays among those that exist today while YouTube Music is off.
 */
export const madeForYouNeedsYouTubeMusic = (id: string): boolean =>
  NEEDS_YOUTUBE_MUSIC.includes(id);

/** The shown ids from what's stored: anything but a list of ids reads as none shown. */
export const parseSmartPlaylistsShown = (stored: string | null): readonly string[] => {
  if (stored === null || stored === "") return [];
  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const ids: string[] = [];
  for (const id of value) if (typeof id === "string" && !ids.includes(id)) ids.push(id);
  return ids;
};

/** What to store for [shown]: null (nothing, the default) when none is on. */
export const storedSmartPlaylistsShown = (shown: readonly string[]): string | null =>
  shown.length === 0 ? null : JSON.stringify(shown);

/** Whether two choices hold the same ids in the same order. */
export const sameSmartPlaylistsShown = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id, index) => id === b[index]);

/**
 * [shown] with [id] switched [on]: switched on goes last, switched off leaves
 * the rest in their order. One already as asked leaves [shown] as it is.
 */
export const switchSmartPlaylist = (
  shown: readonly string[],
  id: string,
  on: boolean,
): readonly string[] => {
  if (shown.includes(id) === on) return shown;
  return on ? [...shown, id] : shown.filter((other) => other !== id);
};

/** Whether [id] shows in Playlists with YouTube Music [ytMusic]. */
const showsNow = (shown: readonly string[], id: string, ytMusic: boolean): boolean =>
  shown.includes(id) && (ytMusic || !madeForYouNeedsYouTubeMusic(id));

/**
 * The smart playlists Playlists and the car list before the owner's own,
 * whatever their sort: those of [playlists] (every one that exists today, in
 * Home's order) that are in [shown], in Home's order, songs or none. One that
 * needs YouTube Music leaves while it's off.
 */
export const smartPlaylistsInPlaylists = <P extends { readonly id: string }>(
  playlists: readonly P[],
  shown: readonly string[],
  ytMusic: boolean,
): P[] => playlists.filter((playlist) => showsNow(shown, playlist.id, ytMusic));

/** A row of the Smart playlists card: one playlist's switch. */
export interface SmartPlaylistSwitch<I extends string = string> {
  readonly id: I;
  /** Whether it shows in Playlists: off while it needs YouTube Music and that's off. */
  readonly on: boolean;
  /** Greyed with "Needs YouTube Music", and can't be switched. */
  readonly needsYouTubeMusic: boolean;
}

/**
 * The Smart playlists card's switches: one per playlist of [playlists] (every
 * one that exists today, in Home's order, each Throwbacks step its own), on
 * where [shown] has it.
 */
export const smartPlaylistSwitches = <I extends string>(
  playlists: readonly { readonly id: I }[],
  shown: readonly string[],
  ytMusic: boolean,
): SmartPlaylistSwitch<I>[] =>
  playlists.map(({ id }) => ({
    id,
    on: showsNow(shown, id, ytMusic),
    needsYouTubeMusic: !ytMusic && madeForYouNeedsYouTubeMusic(id),
  }));
