import {
  artistFindText,
  createFindableList,
  mergeFollowArtistSearch,
  type DeezerFollowArtist,
} from "@wave/core";
import { askFollowArtists } from "@wave/client/follows/followArtistSearch";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { useScreenSight } from "@/lib/screenSight";
import { followedArtistsEnabled } from "@/settings/followedArtists";
import { useFollows } from "./follows";
import { useArtists } from "./hooks";

/** Local matches show immediately; only the artist query goes to Deezer after a pause. */
export const useFollowArtistSearch = (query: string, enabled: boolean) => {
  const artists = useArtists();
  const finder = useMemo(
    () => createFindableList(artists, (artist) => artistFindText(artist.name), true),
    [artists],
  );
  const follows = useFollows();
  const followFinder = useMemo(
    () => createFindableList(follows, (follow) => artistFindText(follow.name), true),
    [follows],
  );
  const text = query.trim();
  const sight = useScreenSight();
  const visible = useSyncExternalStore(sight.subscribe, sight.visible);
  const [answer, setAnswer] = useState<{
    query: string;
    artists: readonly DeezerFollowArtist[];
    failed: boolean;
  } | null>(null);

  useEffect(() => {
    if (text === "" || !enabled || !visible) return;
    const controller = new AbortController();
    let current = true;
    // The request gets 10 s once the 350 ms debounce has passed.
    const timeout = setTimeout(() => controller.abort(), 10_350);
    const debounce = setTimeout(() => {
      if (!followedArtistsEnabled()) return;
      void (async () => {
        const found = await askFollowArtists(fetch, text, controller.signal);
        clearTimeout(timeout);
        if (current) setAnswer({ query: text, artists: found ?? [], failed: found === null });
      })();
    }, 350);
    return () => {
      current = false;
      clearTimeout(debounce);
      clearTimeout(timeout);
      controller.abort();
    };
  }, [text, enabled, visible]);

  const online = enabled && answer?.query === text ? answer : null;
  return {
    results:
      text === ""
        ? []
        : mergeFollowArtistSearch(
            artists,
            finder.show(text).songs,
            online?.artists ?? [],
            followFinder.show(text).songs,
          ),
    failed: online?.failed ?? false,
    pending: enabled && online === null,
  };
};
