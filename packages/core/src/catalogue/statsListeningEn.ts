/** Stats' chart of time listened, under the chosen period's total. */
export const statsListeningEn = {
  title: "Time listened",
  /** A day under the chart: "Nov 26". */
  axisDay: (month: string, day: number) => `${month} ${day}`,
  /** The chart as TalkBack reads it. [from], [to] and [most] are days, months or years. */
  summary: (from: string, to: string, most: string, time: string) =>
    `Time listened from ${from} to ${to}. Most: ${most}, ${time}`,
  /** A bar as TalkBack names it: it opens Listening History there. */
  open: (when: string, time: string) => `Open ${when} in Listening History, ${time}`,
};
