import { lookGalleryPath } from "@wave/core";

import { waveSyncUrl } from "./waveAccount";

/**
 * The gallery page [cursor] names, most applied first, from the sync service, asked with no
 * session. The phone never asks for `sort=new` since #1836.
 */
export const fetchGalleryPage = async (cursor: string | null): Promise<string> => {
  if (waveSyncUrl === null) throw new Error("This build has no sync service");
  const response = await fetch(`${waveSyncUrl}${lookGalleryPath("popular", cursor)}`);
  if (!response.ok) throw new Error(`The gallery answered ${response.status}`);
  return response.text();
};

/** Sends a signed-out apply's [body] to the sync service's [path]. */
export const sendSignedOutApply = async (path: string, body: string): Promise<void> => {
  if (waveSyncUrl === null) return;
  await fetch(`${waveSyncUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
};
