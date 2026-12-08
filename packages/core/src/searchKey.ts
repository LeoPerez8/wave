/**
 * Search's search key (#1953). With the field at the bottom (#1936), the first
 * result is the row farthest from the thumb, so the keyboard's search key does
 * what a tap on it does. It takes a row only when the results shown are for the
 * query as typed: never one left from an older query.
 */

/** What a row of Search's results is to the search key. */
export type SearchKeyRowKind =
  /** A result a tap acts on: a song, album, artist, playlist, genre or lyric. */
  | "result"
  /** A placeholder for results still loading. */
  | "pending"
  /** A section head, "Show all", a quiet line: nothing the key takes. */
  | "other";

export interface SearchKeyInput<Row> {
  /** The query as typed in the field. */
  readonly typed: string;
  /** The query the results shown are for; null while the Library is getting ready to search. */
  readonly resultsFor: string | null;
  /** The rows shown, in order, with the filters on already applied. */
  readonly rows: readonly Row[];
  readonly kindOf: (row: Row) => SearchKeyRowKind;
  /** Songs are being selected: a tap checks a song rather than playing it. */
  readonly selecting: boolean;
}

/**
 * The row the search key takes: the first result row shown, when the results
 * are for the query as typed. Null when there is none (nothing typed, the
 * Library still getting ready, results catching up, nothing found, or a
 * loading placeholder before any result), or while selecting: the key then
 * only remembers the search.
 */
export const searchKeyRow = <Row>({
  typed,
  resultsFor,
  rows,
  kindOf,
  selecting,
}: SearchKeyInput<Row>): Row | null => {
  if (selecting || typed.trim() === "" || resultsFor !== typed) return null;
  for (const row of rows) {
    const kind = kindOf(row);
    if (kind === "result") return row;
    if (kind === "pending") return null;
  }
  return null;
};
