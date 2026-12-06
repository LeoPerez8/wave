import { useEffect, useSyncExternalStore } from "react";

import { persistedSetting } from "@/lib/persistedSetting";
import { WaveAccount } from "@/native/waveAccount";

import { fetchGalleryPage, sendSignedOutApply } from "./communityLooksRequests.ts";
import { communityLooksStore, type CommunityLooks } from "./communityLooksStore";
import { waveAccountKey, watchWaveAccount } from "./galleryRequest.ts";
import { lookApplyRecorder } from "./lookApplies";
import { onCommunityLookApplied } from "./looks";
import { waveSyncUrl } from "./waveAccount";

/** The gallery's first page as last loaded, shown offline. */
const keptPage = persistedSetting<string | null>({
  key: "looks.community",
  read: (stored) => stored,
  write: (page) => page,
});

// The gallery has one order since #1836: the New page an older Wave kept goes.
const keptNewPage = persistedSetting<string | null>({
  key: "looks.community.new",
  read: (stored) => stored,
  write: (page) => page,
});
if (keptNewPage.get() !== null) keptNewPage.set(null);

/** The community gallery, most applied first, from the sync service's public route. */
const gallery = communityLooksStore({ fetchPage: fetchGalleryPage, kept: keptPage });

/** Whether this build can show Community Looks at all. */
export const communityLooksAvailable = waveSyncUrl !== null;

// Each account's gallery leaves out its own Looks: when the Wave account changes, the pages
// shown and kept are another account's, so they load again.
if (communityLooksAvailable) {
  watchWaveAccount({
    current: async () => waveAccountKey(await WaveAccount.session()),
    onChange: (listener) =>
      WaveAccount.addListener("onSessionChanged", (session) => listener(waveAccountKey(session))),
    changed: () => void gallery.restart(),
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

/** Loads the gallery's first page again. */
export const reloadCommunityLooks = (): Promise<void> => gallery.load();

/** Loads the gallery's next page, when one waits. */
export const loadMoreCommunityLooks = (): Promise<void> => gallery.loadMore();

/** The community gallery, most applied first; the first screen that shows it loads it. */
export const useCommunityLooks = (): CommunityLooks => {
  const shown = useSyncExternalStore(gallery.subscribe, gallery.get);
  useEffect(() => {
    if (communityLooksAvailable && gallery.get().status === "idle") void gallery.load();
  }, []);
  return shown;
};
