/** The stable day identity carried by the first visible history row. */
export const historyDayHandoff = (item: {
  readonly kind: "day" | "play";
  readonly key: string;
  readonly dayKey?: string;
}): string | undefined => (item.kind === "day" ? item.key : item.dayKey);

type DayRow = { readonly kind: "day"; readonly key: string; readonly title: string };
type HistoryRow = DayRow | { readonly kind: "play"; readonly key: string; readonly dayKey: string };

/** Resolve a pinned heading from today's rows, so its title and totals cannot go stale. */
export const pinnedHistoryDay = (
  rows: readonly HistoryRow[],
  key: string | undefined,
  searching: boolean,
): DayRow | undefined =>
  searching || key === undefined
    ? undefined
    : rows.find((row): row is DayRow => row.kind === "day" && row.key === key);

/** Keep a list heading unless that exact day currently has a pinned heading. */
export const suppressHistoryDayHeading = (
  item: HistoryRow,
  pinnedKey: string | undefined,
): boolean => item.kind === "day" && pinnedKey !== undefined && item.key === pinnedKey;
