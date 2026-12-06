import type { LookGallerySort } from "@wave/core";

/** Web canvas: the gallery is empty, and nothing reaches the sync service (communityLooksRequests.ts). */
export const fetchGalleryPage = async (
  _sort: LookGallerySort,
  _cursor: string | null,
): Promise<string> => JSON.stringify({ looks: [], next: null });

/** Web canvas: an apply goes nowhere. */
export const sendSignedOutApply = async (_path: string, _body: string): Promise<void> => {};
