/** The day heading carried by the first visible history row. */
export const historyDayHandoff = (item: {
  readonly kind: "day" | "play";
  readonly title?: string;
  readonly dayTitle?: string;
}): string | undefined => (item.kind === "day" ? item.title : item.dayTitle);
