import type { LookGallerySort } from "@wave/core";
import { useEffect, useSyncExternalStore } from "react";

import { persistedSetting } from "@/lib/persistedSetting";
import { WaveAccount } from "@/native/waveAccount";

import { fetchGalleryPage, sendSignedOutApply } from "./communityLooksRequests.ts";
import { communityLooksStore, type CommunityLooks } from "./communityLooksStore";
import { waveAccountKey, watchWaveAccount } from "./galleryRequest.ts";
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

/** The community gallery in [sort] from the sync service's public route. */
const galleryIn = (sort: LookGallerySort) =>
  communityLooksStore({
    fetchPage: (cursor) => fetchGalleryPage(sort, cursor),
    kept: keptPage(sort),
  });

const galleries = { popular: galleryIn("popular"), new: galleryIn("new") } as const;

/** Whether this build can show Community Looks at all. */
export const communityLooksAvailable = waveSyncUrl !== null;

// Each account's gallery leaves out its own Looks: when the Wave account changes, the pages
// shown and kept are another account's, so they load again.
if (communityLooksAvailable) {
  watchWaveAccount({
    current: async () => waveAccountKey(await WaveAccount.session()),
    onChange: (listener) =>
      WaveAccount.addListener("onSessionChanged", (session) => listener(waveAccountKey(session))),
    changed: () => {
      for (const gallery of Object.values(galleries)) void gallery.restart();
    },
  });
}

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
  sendSignedOut: sendSignedOutApply,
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
