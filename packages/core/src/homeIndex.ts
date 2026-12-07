import type { HomeSectionId } from "./homeSections.ts";

/**
 * Home's sections that show as an index row (their title and a count) opening a
 * page of their own, instead of a shelf or a list drawn on Home (#1697, #1698, #1699).
 */
export const HOME_INDEX_SECTIONS: readonly HomeSectionId[] = [
  "in-your-orbit",
  "from-your-library",
  "recently-added",
  "most-played",
  "most-played-albums",
  "most-played-artists",
  "favorites",
  "stats",
];

/** Whether Home draws the section [id] as an index row. */
export const homeIndexSection = (id: HomeSectionId): boolean => HOME_INDEX_SECTIONS.includes(id);

/**
 * For each entry of Home's list (a section's id, or null for a line that isn't one),
 * whether it is an index row joined to an index row right above it: joined rows
 * sit under one another as one list, and the first of a run leaves a section's gap.
 */
export const homeIndexJoins = (ids: readonly (HomeSectionId | null)[]): boolean[] =>
  ids.map((id, place) => {
    const before = place === 0 ? null : ids[place - 1]!;
    return id !== null && before !== null && homeIndexSection(id) && homeIndexSection(before);
  });

/**
 * Which of [count] songs the Magic Queue's cover of the day shows on the local
 * [day] ("2026-12-04"): the same one all day, another the next (#1695); -1 with none.
 */
export const discoverCoverPick = (count: number, day: string): number => {
  if (count <= 0) return -1;
  let hash = 0;
  for (const char of day) hash = (hash * 31 + char.charCodeAt(0)) % 1_000_003;
  return hash % count;
};
