/** What Search shows, for deciding whether its Top Result is a lone song (`searchLeadSong`). */
export interface SearchLeadInput<K> {
  /** Filter pills are on: each section is its full list and there's no Top Result. */
  readonly filtered: boolean;
  /** The Top Result's track, by identity; null when the Top Result isn't a song. */
  readonly top: K | null;
  /** The tracks the Songs group lists (the Library's, then YT Music's in their places). */
  readonly songs: readonly K[];
  /** How many songs the Songs group counts, more than it lists when capped. */
  readonly songTotal: number;
}

/**
 * Search's lead song (#2372): when the only song result is the Top Result's own track, the track
 * shows once, as the Top Result, and the Songs group goes. Otherwise null: the Songs group stays,
 * and filtered searches keep their full lists. [held] is the lead this query already showed:
 * it stays while the Top Result is that track, so songs that arrive late (YT Music's) join the
 * Songs group under it rather than reshaping the row under the finger.
 */
export const searchLeadSong = <K>(shown: SearchLeadInput<K>, held: K | null = null): K | null => {
  const { filtered, top, songs, songTotal } = shown;
  if (filtered || top === null) return null;
  if (held !== null && held === top) return top;
  return songTotal === 1 && songs.length === 1 && songs[0] === top ? top : null;
};
