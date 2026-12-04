import { libraryQuery, useLibraryQuery } from "@/library/hooks";
import { LibraryStore } from "@/library/LibraryStore";
import type { AlbumRow } from "@wave/client";
import type { MostPlayedRow } from "@wave/client/db/playHistory";

const recentlyAddedPage = libraryQuery(
  "home:recentlyAddedPage",
  { tracks: true },
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  LibraryStore.use((store) => store.recentlyAddedList),
);

const mostPlayedPage = libraryQuery(
  "home:mostPlayedPage",
  { tracks: true, plays: true },
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  LibraryStore.use((store) => store.mostPlayedList),
);

/** All albums for Home's Recently added page, newest first. */
export const useRecentlyAddedPage = (): readonly AlbumRow[] | undefined =>
  useLibraryQuery<readonly AlbumRow[] | undefined>(recentlyAddedPage, undefined);

/** The all-time Most played page, beyond Home's ten-song preview. */
export const useMostPlayedPage = (): readonly MostPlayedRow[] | undefined =>
  useLibraryQuery<readonly MostPlayedRow[] | undefined>(mostPlayedPage, undefined);
