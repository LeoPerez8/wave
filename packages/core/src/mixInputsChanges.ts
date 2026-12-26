/**
 * What Home's mix inputs (the recommendation snapshot's Library part,
 * docs/spec.md "Recommendation snapshot") read again after writes (#1553):
 * only the sources a write touched, and only its items when it names them.
 * A play reads the song played, a playlist edit the playlist edited, and the
 * rest (the Library's songs, the 20,000-odd playlist entries) is kept.
 */
import type { LibraryChange } from "./libraryQueries.ts";

/** Items read again: none, these ids, or every one. */
export type MixInputsItems = false | readonly number[] | true;

/** The mix input sources a read must read again; `MIX_INPUTS_KEPT` reads none. */
export interface MixInputsStale {
  /** The Library's songs, artists and credits (and what's derived from them). */
  readonly tracks: boolean;
  /**
   * The play history's totals, recording keys and credits: the Library songs
   * played (ids), or every one, with the streamed plays (true).
   */
  readonly plays: MixInputsItems;
  /** The playlists' entries that aren't Library songs: the playlists edited (ids), or all. */
  readonly playlists: MixInputsItems;
  /** The songs streamed before streamed plays were recorded. */
  readonly streamed: boolean;
  /** The streamed plays alone (a streamed song played, #1588); `plays: true` reads them too. */
  readonly streamedPlays: boolean;
}

/** Nothing to read again. */
export const MIX_INPUTS_KEPT: MixInputsStale = {
  tracks: false,
  plays: false,
  playlists: false,
  streamed: false,
  streamedPlays: false,
};

const withItems = (items: MixInputsItems, ids: readonly number[] | undefined): MixInputsItems => {
  if (items === true || ids === undefined) return true;
  const kept = items === false ? [] : items;
  const added = ids.filter((id, i) => !kept.includes(id) && ids.indexOf(id) === i);
  return added.length === 0 && items !== false ? items : [...kept, ...added];
};

/** [stale] once [change] is written too. */
export const mixInputsAfter = (stale: MixInputsStale, change: LibraryChange): MixInputsStale => {
  switch (change.kind) {
    case "tracks":
      // Plays are credited and kept by Library song; a song saved by a
      // download (not a scan) can take over playlist entries.
      return {
        ...stale,
        tracks: true,
        plays: true,
        playlists: change.scanned === true ? stale.playlists : true,
      };
    case "plays":
      return change.streamedOnly === true && change.ids === undefined
        ? { ...stale, streamedPlays: true }
        : { ...stale, plays: withItems(stale.plays, change.ids) };
    case "playlists":
      return { ...stale, playlists: withItems(stale.playlists, change.ids) };
    case "streamed":
      return { ...stale, streamed: true };
    case "favorites":
    case "sound":
    case "releaseDates":
    case "folders":
      return stale;
  }
};

/** Every source read again: a read from scratch. */
export const MIX_INPUTS_STALE: MixInputsStale = {
  tracks: true,
  plays: true,
  playlists: true,
  streamed: true,
  streamedPlays: true,
};

/** What [a] and [b] read again together (a read that didn't end gives its own back). */
export const mixInputsJoined = (a: MixInputsStale, b: MixInputsStale): MixInputsStale => ({
  tracks: a.tracks || b.tracks,
  plays: b.plays === false ? a.plays : withItems(a.plays, b.plays === true ? undefined : b.plays),
  playlists:
    b.playlists === false
      ? a.playlists
      : withItems(a.playlists, b.playlists === true ? undefined : b.playlists),
  streamed: a.streamed || b.streamed,
  streamedPlays: a.streamedPlays || b.streamedPlays,
});

/** Whether [stale] reads nothing again. */
export const mixInputsKept = (stale: MixInputsStale): boolean =>
  !stale.tracks &&
  stale.plays === false &&
  stale.playlists === false &&
  !stale.streamed &&
  !stale.streamedPlays;
