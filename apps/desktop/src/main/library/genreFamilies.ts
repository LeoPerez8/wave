/** The Library's genre families as the desktop names them: by a row id, where a genre's id goes. */
import type { LibraryDatabase } from "@wave/client/db/database";
import { listGenres } from "@wave/client/db/libraryQueries";
import {
  catalogueOf,
  genreFamilyList,
  LISTED_FAMILIES,
  type AppLanguage,
  type BrowseSort,
} from "@wave/core";
import { isGenreFamilyId } from "../../shared/browse.ts";

/** Core's families and genres of the Library, from the genres' own counts: no song is read. */
export const genreFamilies = (
  db: LibraryDatabase,
  language: AppLanguage = "en",
  sort: BrowseSort = { key: "name", descending: false },
) => genreFamilyList(listGenres(db), catalogueOf(language, "desktop"), sort);

type Family = ReturnType<typeof genreFamilies>["families"][number];

const CURATED = LISTED_FAMILIES.map((family) => family.key);

/**
 * [family]'s own id: negative, the same whatever the sort, the language and the Library's other
 * genres. A family outside Core's table shares no genre with another, so its first stored genre
 * tells it.
 */
const familyId = ({ key, genres }: Family): number => {
  const curated = CURATED.indexOf(key);
  return curated === -1
    ? -(CURATED.length + Math.min(...genres.map((genre) => genre.id)))
    : -(curated + 1);
};

/** [family]'s row id: its only genre's, or its own. */
export const familyRowId = (family: Family): number =>
  family.genres.length === 1 ? family.genres[0]!.id : familyId(family);

/**
 * What the ids of genres and families stand for now. The families are worked out once, when the
 * first of theirs is asked for.
 */
export const genreLookup = (db: LibraryDatabase) => {
  let families: ReadonlyMap<number, Family> | undefined;
  /** Undefined for a family that is gone; one left with a single genre is still found by its own id. */
  const family = (id: number): Family | undefined => {
    families ??= new Map(genreFamilies(db).families.map((listed) => [familyId(listed), listed]));
    return families.get(id);
  };
  return {
    family,
    /** The stored genres [id] stands for: itself, or a family's; none for a family that is gone. */
    genreIds: (id: number): readonly number[] =>
      isGenreFamilyId(id) ? (family(id)?.genres.map((genre) => genre.id) ?? []) : [id],
    /** The id of the row [id] has now: a family left with one genre is that genre's. */
    rowId: (id: number): number => {
      const found = isGenreFamilyId(id) ? family(id) : undefined;
      return found === undefined ? id : familyRowId(found);
    },
  };
};
