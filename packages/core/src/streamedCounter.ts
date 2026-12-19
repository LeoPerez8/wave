/** Approximate start times for old local streams missing from the counted history. */
export const recoveredStreamDates = (
  counter: {
    readonly firstPlayedAt: number;
    readonly lastPlayedAt: number;
    readonly plays: number;
  },
  alreadyCounted: number,
): number[] => {
  const { firstPlayedAt, lastPlayedAt, plays } = counter;
  const missing = Math.max(0, plays - alreadyCounted);
  if (missing === 1) return [lastPlayedAt];
  return Array.from(
    { length: missing },
    (_, i) => firstPlayedAt + Math.round(((lastPlayedAt - firstPlayedAt) * i) / (missing - 1)),
  );
};
