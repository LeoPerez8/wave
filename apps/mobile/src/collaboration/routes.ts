import { isDetailPath } from "@wave/core";

import { router } from "@/lib/timingRouter";
import { currentPath } from "@/library/routes";

/**
 * The Collaboration screen of the playlist [playlistId], from its members line or its menu;
 * with [invite], the invite search over it (Make Collaborative), so Back lands on Collaboration.
 * It notes whether the playlist's page is under it, which leaving closes too (`leaveCollaboration`).
 */
export const openCollaboration = (
  playlistId: number,
  { invite = false }: { readonly invite?: boolean } = {},
): void => {
  router.push({
    pathname: "/library/playlist/[id]/collaboration",
    params: {
      id: String(playlistId),
      ...(isDetailPath(currentPath(), "playlist", playlistId) ? { overPlaylist: "1" } : {}),
    },
  });
  if (invite) openInviteSearch(playlistId);
};

/** The playlist was left: closes its Collaboration screen, and its page when that is underneath. */
export const leaveCollaboration = (overPlaylist: boolean): void => {
  router.back();
  if (overPlaylist) router.back();
};

/** The invite search over the playlist [playlistId], its field focused (Invite People). */
export const openInviteSearch = (playlistId: number): void => {
  router.push({ pathname: "/library/playlist/[id]/invite", params: { id: String(playlistId) } });
};

/** The invitation [inviteId]'s preview: the playlist as it is, with Decline and Accept. */
export const openInvitePreview = (inviteId: string): void => {
  router.push({ pathname: "/playlist-invite/[id]", params: { id: inviteId } });
};
