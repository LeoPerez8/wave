import type { DetailedSong } from "@wave/client/songDetails";
import type { SongStatsInput } from "@wave/core";
import { useEffect, useMemo } from "react";

import { useLastDefined, useLocalDay } from "@/home/useLocalDay";
import { LibraryStore } from "@/library/LibraryStore";
import { keepRecentlyOpened, libraryQuery, useLibraryQuery } from "@/library/sharedQueries";

/**
 * What [song]'s stats page shows, undefined until read; kept for a quick return once opened. The
 * page says "Today" and ends its months at this one, so the local day is in the key.
 */
export const useSongStats = (song: DetailedSong): SongStatsInput | undefined => {
  const key = JSON.stringify(song);
  const { day } = useLocalDay();
  const songStatsQuery = useMemo(
    () =>
      libraryQuery(
        `song-stats:${day}:${key}`,
        { plays: true, tracks: true },
        // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
        LibraryStore.use((store) => store.songStats(JSON.parse(key) as DetailedSong)),
      ),
    [key, day],
  );
  useEffect(() => keepRecentlyOpened(songStatsQuery), [songStatsQuery]);
  return useLastDefined(useLibraryQuery<SongStatsInput | undefined>(songStatsQuery, undefined));
};
