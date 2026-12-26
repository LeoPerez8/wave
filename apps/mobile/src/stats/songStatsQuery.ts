import type { DetailedSong } from "@wave/client/songDetails";
import type { SongStatsInput } from "@wave/core";
import { useEffect, useMemo } from "react";

import { LibraryStore } from "@/library/LibraryStore";
import { keepRecentlyOpened, libraryQuery, useLibraryQuery } from "@/library/sharedQueries";

/** What [song]'s stats page shows, undefined until read; kept for a quick return once opened. */
export const useSongStats = (song: DetailedSong): SongStatsInput | undefined => {
  const key = JSON.stringify(song);
  const songStatsQuery = useMemo(
    () =>
      libraryQuery(
        `song-stats:${key}`,
        { plays: true, tracks: true },
        // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
        LibraryStore.use((store) => store.songStats(JSON.parse(key) as DetailedSong)),
      ),
    [key],
  );
  useEffect(() => keepRecentlyOpened(songStatsQuery), [songStatsQuery]);
  return useLibraryQuery<SongStatsInput | undefined>(songStatsQuery, undefined);
};
