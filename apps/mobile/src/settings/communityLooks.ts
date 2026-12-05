import { lookGalleryPath, type LookGallerySort } from "@wave/core";
import { useEffect, useSyncExternalStore } from "react";

import { persistedSetting } from "@/lib/persistedSetting";
import { WaveAccount } from "@/native/waveAccount";

import { communityLooksStore, type CommunityLooks } from "./communityLooksStore";
import { lookApplyRecorder } from "./lookApplies";
import { onCommunityLookApplied } from "./looks";
import { waveSyncUrl } from "./waveAccount";

/** The gallery's first page in [sort] as last loaded, shown offline. Popular keeps the old key. */
const keptPage = (sort: LookGallerySort) =>
  persistedSetting<string | null>({
    key: sort === "popular" ? "looks.community" : `looks.community.${sort}`,
    read: (stored) => stored,
    write: (page) => page,
  });

/** The community gallery in [sort] from the sync service's public route; no session is sent. */
const galleryIn = (sort: LookGallerySort) =>
  communityLooksStore({
    fetchPage: async (cursor) => {
      if (waveSyncUrl === null) throw new Error("This build has no sync service");
      const response = await fetch(`${waveSyncUrl}${lookGalleryPath(sort, cursor)}`);
      if (!response.ok) throw new Error(`The gallery answered ${response.status}`);
      return response.text();
    },
    kept: keptPage(sort),
  });

const galleries = { popular: galleryIn("popular"), new: galleryIn("new") } as const;

/** Whether this build can show Community Looks at all. */
export const communityLooksAvailable = waveSyncUrl !== null;

/** The random id this phone records applies by while signed out; sent nowhere else. */
const applierId = persistedSetting<string | null>({
  key: "looks.applierId",
  read: (stored) => stored,
  write: (id) => id,
});

// Apply on a community Look counts toward Popular: by the Wave account when signed in.
const recordApply = lookApplyRecorder({
  signedIn: async () => (await WaveAccount.session()).status === "signedIn",
  sendWithSession: (path, body) => WaveAccount.request("POST", path, body),
  sendSignedOut: async (path, body) => {
    if (waveSyncUrl === null) return;
    await fetch(`${waveSyncUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
  },
  applierId,
});
onCommunityLookApplied((id) => {
  if (communityLooksAvailable) void recordApply(id);
});

/** Loads the gallery's first page in [sort] again (Popular unless said). */
export const reloadCommunityLooks = (sort: LookGallerySort = "popular"): Promise<void> =>
  galleries[sort].load();

/** Loads the gallery's next page in [sort], when one waits. */
export const loadMoreCommunityLooks = (sort: LookGallerySort = "popular"): Promise<void> =>
  galleries[sort].loadMore();

/** The community gallery in [sort] (Popular unless said); the first screen that shows it loads it. */
export const useCommunityLooks = (sort: LookGallerySort = "popular"): CommunityLooks => {
  const gallery = galleries[sort];
  const shown = useSyncExternalStore(gallery.subscribe, gallery.get);
  useEffect(() => {
    if (communityLooksAvailable && gallery.get().status === "idle") void gallery.load();
  }, [gallery]);
  return shown;
};
