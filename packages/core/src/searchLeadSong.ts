import type { SearchFilter } from "./searchFilters.ts";

/** A phrase favors a playable timed match. Keep an equally good existing top result. */
export const searchLeadSong = <K>(
  top: K | null,
  phrase: boolean,
  matches: readonly { readonly id: K; readonly timed: boolean }[],
): K | null => {
  if (!phrase || matches.some((match) => match.timed && match.id === top)) return top;
  return matches.find((match) => match.timed)?.id ?? top;
};

/** Partition before previews so totals, selection and Show all refer to the same songs. */
export const searchSongGroups = <T, K>(input: {
  sections: readonly SearchFilter[];
  phrase: boolean;
  current: boolean;
  matches: readonly K[];
  lead: T | null;
  songs: readonly T[];
  covers: readonly T[];
  total: number;
  identity: (row: T) => K | null;
}) => {
  const { sections, phrase, current, matches, lead, songs, covers, total, identity } = input;
  const filtered = sections.length > 0;
  const preferLyrics = current && (filtered ? sections.includes("lyrics") : phrase);
  const excluded = new Set<K | null>(preferLyrics ? matches : []);
  if (lead !== null) excluded.add(identity(lead));
  const keep = (row: T) => !excluded.has(identity(row));
  const remaining = songs.filter(keep);
  const versions = sections.includes("coversAndRemixes") ? covers.filter(keep) : [];
  // As they stand on screen: selected songs keep this order.
  const selectable = filtered
    ? sections.flatMap((section) =>
        section === "songs" ? remaining : section === "coversAndRemixes" ? versions : [],
      )
    : [...(lead === null ? [] : [lead]), ...remaining];
  return {
    remaining,
    covers: versions,
    total: total - (songs.length - remaining.length),
    selectable,
  };
};
