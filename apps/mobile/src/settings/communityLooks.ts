import { lookGalleryPath } from "@wave/core";
import { useEffect, useSyncExternalStore } from "react";

import { persistedSetting } from "@/lib/persistedSetting";

import { communityLooksStore, type CommunityLooks } from "./communityLooksStore";
import { waveSyncUrl } from "./waveAccount";

/** The gallery's first page as last loaded, shown offline. */
const keptPage = persistedSetting<string | null>({
  key: "looks.community",
  read: (stored) => stored,
  write: (page) => page,
});

/** The community gallery from the sync service's public route; no session is sent. */
const gallery = communityLooksStore({
  fetchPage: async (cursor) => {
    if (waveSyncUrl === null) throw new Error("This build has no sync service");
    const response = await fetch(`${waveSyncUrl}${lookGalleryPath("new", cursor)}`);
    if (!response.ok) throw new Error(`The gallery answered ${response.status}`);
    return response.text();
  },
  kept: keptPage,
});

/** Whether this build can show Community Looks at all. */
export const communityLooksAvailable = waveSyncUrl !== null;

/** Loads the gallery's first page again. */
export const reloadCommunityLooks = (): Promise<void> => gallery.load();

/** Loads the gallery's next page, when one waits. */
export const loadMoreCommunityLooks = (): Promise<void> => gallery.loadMore();

/** The community gallery; the first screen that shows it loads it. */
export const useCommunityLooks = (): CommunityLooks => {
  const shown = useSyncExternalStore(gallery.subscribe, gallery.get);
  useEffect(() => {
    if (communityLooksAvailable && gallery.get().status === "idle") void gallery.load();
  }, []);
  return shown;
};
