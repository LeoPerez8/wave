/** The Library's genre families as the desktop names them: by a row id, where a genre's id goes. */
import type { LibraryDatabase } from "@wave/client/db/database";
import { listGenres } from "@wave/client/db/libraryQueries";
import {
  catalogueOf,
  GENRE_FAMILIES,
  genreFamilyList,
  NOISE_FAMILY,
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

const CURATED = [...GENRE_FAMILIES, NOISE_FAMILY].map((family) => family.key);

/**
 * [family]'s row id: its only genre's, or a negative one of its own, the same whatever the sort,
 * the language and the Library's other genres. A family outside Core's table shares no genre with
 * another, so its first stored genre tells it.
 */
export const familyRowId = ({ key, genres }: Family): number => {
  if (genres.length === 1) return genres[0]!.id;
  const curated = CURATED.indexOf(key);
  return curated === -1
    ? -(CURATED.length + Math.min(...genres.map((genre) => genre.id)))
    : -(curated + 1);
};

export const genreFamilyOf = (db: LibraryDatabase, id: number): Family | undefined =>
  genreFamilies(db).families.find((family) => familyRowId(family) === id);

/** The stored genres [id] stands for: itself, or a family's; none for a family that is gone. */
export const genreIdsOf = (db: LibraryDatabase, id: number): readonly number[] =>
  isGenreFamilyId(id) ? (genreFamilyOf(db, id)?.genres.map((genre) => genre.id) ?? []) : [id];
