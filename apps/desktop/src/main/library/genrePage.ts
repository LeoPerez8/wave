/** Library › Genres' table (#2857): Core's rows of families and genres, a page at a time. */
import type { LibraryDatabase } from "@wave/client/db/database";
import {
  createFindMatcher,
  familyBarParts,
  genreEntryFindText,
  genreEntryNamed,
  genreListRows,
  sortKey,
  type AppLanguage,
  type GenreListRow,
} from "@wave/core";
import {
  FAMILY_PLAY_ID,
  type BrowsePage,
  type BrowseRow,
  type BrowseScope,
} from "../../shared/browse.ts";
import { findOf, row } from "./browseListing.ts";
import { readGenreSort } from "./browseSort.ts";
import { familyRowId, genreFamilies } from "./genreFamilies.ts";

type Genre = ReturnType<typeof genreFamilies>["genres"][number];
type Row = GenreListRow<Genre>;

const WHOLE = familyBarParts([{ trackCount: 1 }]);

/** The rows [scope] shows, in the table's sort: its view's, or with a Find what it finds in either. */
const genreRows = (db: LibraryDatabase, scope: BrowseScope, language?: AppLanguage) => {
  const sort = readGenreSort(db);
  const all = genreFamilies(db, language, sort.by);
  const find = findOf(scope);
  const finds = find === undefined ? null : createFindMatcher(find);
  const entries =
    finds !== null
      ? all.findEntries.filter((entry) => finds(genreEntryFindText(entry)))
      : scope.view === "families"
        ? all.familyEntries
        : all.genreEntries;
  const ids = new Set(scope.open);
  const open = new Set(
    all.families.filter((family) => ids.has(familyRowId(family))).map((family) => family.key),
  );
  return { all, entries, rows: genreListRows(all, entries, open), sort: sort.shown };
};

const shown = (listed: Row): BrowseRow => {
  const { key } = listed;
  if (listed.kind === "play")
    return row({
      id: FAMILY_PLAY_ID,
      title: listed.family.name,
      listed: {
        kind: "play",
        key,
        line: null,
        share: 0,
        parts: [],
        family: familyRowId(listed.family),
      },
    });
  const { line, share } = listed;
  if (listed.kind === "family") {
    const { family, open } = listed;
    return row({
      id: familyRowId(family),
      title: family.name,
      count: family.trackCount,
      listed: { kind: "family", key, line, share, parts: familyBarParts(family.genres), open },
    });
  }
  const { genre, kind } = listed;
  return row({
    id: genre.id,
    title: genre.name,
    count: genre.trackCount,
    listed: { kind, key, line, share, parts: WHOLE },
  });
};

export const genrePage = (
  db: LibraryDatabase,
  scope: BrowseScope,
  offset: number,
  limit: number,
  language?: AppLanguage,
): BrowsePage => {
  const { all, entries, rows, sort } = genreRows(db, scope, language);
  return {
    items: rows.slice(offset, offset + limit).map(shown),
    offset,
    total: rows.length,
    sort,
    genres: {
      families: all.families.length,
      genres: all.genres.length,
      entries: [
        ...new Set(
          entries.map((entry) =>
            entry.kind === "family" ? familyRowId(entry.family) : entry.genre.id,
          ),
        ),
      ],
    },
  };
};

/** The first row filed under [letter] or past it; null while a count or a Find orders the list. */
export const genreLetter = (
  db: LibraryDatabase,
  scope: BrowseScope,
  letter: string,
  language?: AppLanguage,
): number | null => {
  const { rows, sort } = genreRows(db, scope, language);
  if (sort.key === "songCount" || findOf(scope) !== undefined) return null;
  const wanted = sortKey(letter).slice(0, 1);
  const at = rows.findIndex((listed) => {
    if (listed.kind !== "family" && listed.kind !== "genre") return false;
    const first = genreEntryNamed(listed).sort.slice(0, 1);
    return sort.descending ? first <= wanted : first >= wanted;
  });
  return at === -1 ? 0 : at;
};
