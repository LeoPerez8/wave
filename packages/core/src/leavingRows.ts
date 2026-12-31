/** A row on its way out of a list, with the ids that stood above it. */
export interface LeavingRow<Row, Id> {
  readonly row: Row;
  readonly above: readonly Id[];
}

/**
 * [rows] with those in [leaving] still in their places while they play their way out: each under
 * the nearest row above it that is still there. One that came back to [rows] is shown from there.
 */
export const withLeavingRows = <Row, Id>(
  rows: readonly Row[],
  leaving: readonly LeavingRow<Row, Id>[],
  idOf: (row: Row) => Id,
): readonly Row[] => {
  if (leaving.length === 0) return rows;
  const shown = [...rows];
  const at = (id: Id): number => shown.findIndex((row) => idOf(row) === id);
  for (const { row, above } of leaving) {
    if (at(idOf(row)) >= 0) continue;
    const under = above.findLast((id) => at(id) >= 0);
    shown.splice(under === undefined ? 0 : at(under) + 1, 0, row);
  }
  return shown;
};
