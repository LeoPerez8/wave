import { lookGalleryPath } from "@wave/core";

import { WaveAccount } from "@/native/waveAccount";

import { galleryRequester } from "./galleryRequest.ts";
import { waveSyncUrl } from "./waveAccount";

// Signed in, the page goes with the session, so the account's own Looks are left out (#1835).
const requestGallery = galleryRequester({
  signedIn: async () => (await WaveAccount.session()).status === "signedIn",
  withSession: (path) => WaveAccount.request("GET", path, null),
  withoutSession: async (path) => {
    if (waveSyncUrl === null) throw new Error("This build has no sync service");
    const response = await fetch(`${waveSyncUrl}${path}`);
    return { status: response.status, body: await response.text() };
  },
});

/**
 * The gallery page [cursor] names, most applied first, from the sync service. The phone never
 * asks for `sort=new` since #1836.
 */
export const fetchGalleryPage = (cursor: string | null): Promise<string> =>
  requestGallery(lookGalleryPath("popular", cursor));

/** Sends a signed-out apply's [body] to the sync service's [path]. */
export const sendSignedOutApply = async (path: string, body: string): Promise<void> => {
  if (waveSyncUrl === null) return;
  await fetch(`${waveSyncUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
};
