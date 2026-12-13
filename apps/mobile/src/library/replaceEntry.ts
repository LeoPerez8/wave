import { playlistReplaceEntryPath, type PlaylistPlace } from "@wave/core";

import { router } from "@/lib/timingRouter";
import { currentPath } from "./routes";

/**
 * Replace… on an unavailable or unsearched entry: opens the search that
 * picks the song taking its place (`app/library/playlist/[id]/replace.tsx`),
 * on the stack of the playlist it's in.
 */
export const openReplaceEntry = (place: PlaylistPlace): void => {
  router.push(playlistReplaceEntryPath(currentPath(), place));
};
