import { lookGalleryPath, type LookGallerySort } from "@wave/core";

import { waveSyncUrl } from "./waveAccount";

/** The gallery page [cursor] names in [sort], from the sync service, asked with no session. */
export const fetchGalleryPage = async (
  sort: LookGallerySort,
  cursor: string | null,
): Promise<string> => {
  if (waveSyncUrl === null) throw new Error("This build has no sync service");
  const response = await fetch(`${waveSyncUrl}${lookGalleryPath(sort, cursor)}`);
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
