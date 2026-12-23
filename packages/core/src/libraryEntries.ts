/**
 * The Library's entry rows and the owner's arrangement of them: which it
 * shows and in what order, changed in Edit Library, which the Library title's
 * card opens. An entry the arrangement shows is still listed only while it
 * holds something (#2452).
 */
import { sameOrder } from "./homeSections.ts";
import { LIBRARY_SECTION_SLUGS, type LibrarySectionSlug } from "./librarySections.ts";
import { moveItem } from "./playlists.ts";
import { readStoredRecord } from "./storedJson.ts";

/** An entry row: a section, Recognized songs or Followed artists. */
export type LibraryEntryId = LibrarySectionSlug | "recognized" | "followed";

/** Every entry, in the order the Library lists them until the owner arranges it. */
const LIBRARY_ENTRIES: readonly LibraryEntryId[] = [
  ...LIBRARY_SECTION_SLUGS,
  "recognized",
  "followed",
];

/** The entries [values] name, in their order, each once; anything else left out. */
const knownEntries = (values: unknown): LibraryEntryId[] =>
  Array.isArray(values)
    ? [...new Set(values)].filter((value) => LIBRARY_ENTRIES.includes(value))
    : [];

/**
 * The entries a stored value shows, in order. One it neither shows nor hides
 * is newer than the arrangement: it joins after the entry it follows in the
 * default order, on top when none of those show. Nothing stored, or anything
 * unreadable, is every entry.
 */
export const parseLibraryEntries = (stored: string | null): readonly LibraryEntryId[] => {
  const { shown, hidden } = readStoredRecord(stored);
  if (!Array.isArray(shown)) return LIBRARY_ENTRIES;
  const entries = knownEntries(shown);
  const known = new Set([...entries, ...knownEntries(hidden)]);
  LIBRARY_ENTRIES.forEach((id, place) => {
    if (known.has(id)) return;
    const before = LIBRARY_ENTRIES.slice(0, place).findLast((earlier) => entries.includes(earlier));
    entries.splice(before === undefined ? 0 : entries.indexOf(before) + 1, 0, id);
  });
  return entries;
};

/** The entries [shown] leaves out, in the default order. */
export const hiddenLibraryEntries = (shown: readonly LibraryEntryId[]): LibraryEntryId[] =>
  LIBRARY_ENTRIES.filter((id) => !shown.includes(id));

/** What to store for [shown]: null (nothing) for the default. The hidden ones are stored too, so a later entry can tell it's new. */
export const storedLibraryEntries = (shown: readonly LibraryEntryId[]): string | null =>
  sameOrder(shown, LIBRARY_ENTRIES)
    ? null
    : JSON.stringify({ shown, hidden: hiddenLibraryEntries(shown) });

/** A change made in Edit Library. */
export type LibraryEntriesEdit =
  | { readonly remove: LibraryEntryId }
  | { readonly add: LibraryEntryId }
  /** An entry dragged from one place among those shown to another (0-based). */
  | { readonly move: { readonly from: number; readonly to: number } };

/** [shown] after [edit]: a hidden entry leaves, a shown one joins at the bottom, a dragged one lands where it's dropped. */
export const editLibraryEntries = (
  shown: readonly LibraryEntryId[],
  edit: LibraryEntriesEdit,
): readonly LibraryEntryId[] => {
  if ("remove" in edit) return shown.filter((id) => id !== edit.remove);
  if ("add" in edit) return shown.includes(edit.add) ? shown : [...shown, edit.add];
  return moveItem(shown, edit.move.from, edit.move.to);
};

/** What the entries count: [counts] undefined until read. */
export interface LibraryEntryCounts {
  readonly counts: Readonly<Record<LibrarySectionSlug, number>> | undefined;
  readonly recognized: number;
}

/**
 * Whether [id] holds something to list. Playlists and Followed artists always
 * do, as do the sections until the counts answer.
 */
export const libraryEntryHolds = (
  id: LibraryEntryId,
  { counts, recognized }: LibraryEntryCounts,
): boolean => {
  if (id === "playlists" || id === "followed") return true;
  if (id === "recognized") return recognized > 0;
  return counts === undefined || counts[id] > 0;
};
