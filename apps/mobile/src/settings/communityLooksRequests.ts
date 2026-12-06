import { lookGalleryPath, type LookGallerySort } from "@wave/core";

import { WaveAccount } from "@/native/waveAccount";

import { galleryRequester } from "./galleryRequest.ts";
import { waveSyncUrl } from "./waveAccount";

// Signed in, the page goes with the session, so the account's own Looks are left out.
const requestGallery = galleryRequester({
  signedIn: async () => (await WaveAccount.session()).status === "signedIn",
  withSession: (path) => WaveAccount.request("GET", path, null),
  withoutSession: async (path) => {
    if (waveSyncUrl === null) throw new Error("This build has no sync service");
    const response = await fetch(`${waveSyncUrl}${path}`);
    return { status: response.status, body: await response.text() };
  },
});

/** The gallery page [cursor] names in [sort], from the sync service. */
export const fetchGalleryPage = (sort: LookGallerySort, cursor: string | null): Promise<string> =>
  requestGallery(lookGalleryPath(sort, cursor));

/** Sends a signed-out apply's [body] to the sync service's [path]. */
export const sendSignedOutApply = async (path: string, body: string): Promise<void> => {
  if (waveSyncUrl === null) return;
  await fetch(`${waveSyncUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
};
