import { catalogueOf, type AppLanguage } from "./localisation.ts";

/** How many of the songs being added a playlist already holds, of how many distinct ones. */
export interface PlaylistPresence {
  readonly present: number;
  readonly total: number;
}

/**
 * Add to Playlist's check before the tap: for each playlist, how many of
 * [subjectKeys] it already holds. Keys are Core's `playlistSongKey`, the
 * same `planPlaylistSongs` skips by, so the card never promises what the tap
 * won't do. A key given twice counts once. [heldByPlaylist]: the subject's
 * keys each playlist holds (a collaborative one's entries from every member).
 * [countedByPlaylist]: how many more of the subject's distinct songs each
 * playlist holds, counted where they're stored (a Library song by its track
 * id, #2415), so their keys are never read back; they are none of
 * [heldByPlaylist]'s. Playlists holding none are left out.
 */
export const playlistPresence = <Id>(
  subjectKeys: Iterable<string>,
  heldByPlaylist: ReadonlyMap<Id, Iterable<string>>,
  countedByPlaylist: ReadonlyMap<Id, number> = new Map(),
): Map<Id, PlaylistPresence> => {
  const subject = new Set(subjectKeys);
  const presentIn = new Map<Id, number>(countedByPlaylist);
  for (const [id, held] of heldByPlaylist) {
    let present = presentIn.get(id) ?? 0;
    for (const key of new Set(held)) if (subject.has(key)) present += 1;
    presentIn.set(id, present);
  }
  const result = new Map<Id, PlaylistPresence>();
  for (const [id, present] of presentIn) {
    if (present > 0) result.set(id, { present, total: subject.size });
  }
  return result;
};

/** A playlist row's right cell in Add to Playlist: a check when the tap adds nothing, else "+N". */
export type PlaylistMarkCell =
  { readonly kind: "check" } | { readonly kind: "adds"; readonly text: string };

/** A playlist row's mark in Add to Playlist: its second line, its right cell, what TalkBack reads. */
export interface PlaylistMark {
  readonly line: string;
  readonly trailing: PlaylistMarkCell;
  /** Read after the playlist's name. */
  readonly spoken: string;
}

/**
 * [presence]'s mark on its playlist's row. Null when the playlist holds none
 * of the songs: the row keeps its song count.
 */
export const playlistPresenceLine = (
  presence: PlaylistPresence | undefined,
  language: AppLanguage = "en",
): PlaylistMark | null => {
  if (presence === undefined || presence.present === 0) return null;
  const text = catalogueOf(language).playlists.presence;
  const { present, total } = presence;
  if (present >= total) {
    const line = total === 1 ? text.alreadyHere : text.allAlreadyHere;
    return { line, trailing: { kind: "check" }, spoken: line };
  }
  const line = text.someAlreadyHere(present, total);
  return {
    line,
    trailing: { kind: "adds", text: text.adds(total - present) },
    spoken: text.someAlreadyHereSpoken(present, total),
  };
};
