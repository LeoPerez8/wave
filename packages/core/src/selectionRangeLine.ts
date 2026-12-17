import { catalogueOf, type AppLanguage } from "./localisation.ts";
import type { SelectionRange, SelectionRangeKind } from "./selection.ts";

/**
 * Select to Here's card: the action's second line and whether it runs.
 * "From Sina to Meu Bem Querer · 27 songs" names the two ends ([names]: the
 * anchor's and the target's titles); with a search on, "27 songs in this
 * search"; rows left out say so ("2 unavailable left out"). Blocked, the
 * action shows dimmed with why.
 */
export const selectionRangeLine = (
  range: SelectionRange<unknown>,
  names: { readonly from: string; readonly to: string },
  kind: SelectionRangeKind,
  searching: boolean,
  language: AppLanguage = "en",
): { readonly line: string; readonly enabled: boolean } | null => {
  const strings = catalogueOf(language);
  const text = strings.library.selectToHere;
  if (!range.ok) {
    if (range.blocked === "same") return null;
    if (range.blocked === "noAnchor") return { line: text.noAnchor(kind), enabled: false };
    return {
      line: text.nothingNew(kind === "track" || kind === "playlist" ? "feminine" : "masculine"),
      enabled: false,
    };
  }
  const count =
    kind === "track"
      ? strings.playlists.songs(range.keys.length)
      : strings.library.kindCounts[kind](range.keys.length);
  const parts = [searching ? text.inSearch(count) : text.fromTo(names.from, names.to, count)];
  if (range.skipped > 0) parts.push(text.skipped(range.skipped));
  return { line: parts.join(" · "), enabled: true };
};
