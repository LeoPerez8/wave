import { router } from "expo-router";

/**
 * The Collaboration screen of the playlist [playlistId], from its members line or its menu;
 * with [invite], the invite search over it (Make Collaborative), so Back lands on Collaboration.
 */
export const openCollaboration = (
  playlistId: number,
  { invite = false }: { readonly invite?: boolean } = {},
): void => {
  const params = { id: String(playlistId) };
  router.push({ pathname: "/library/playlist/[id]/collaboration", params });
  if (invite) router.push({ pathname: "/library/playlist/[id]/invite", params });
};

/** The invitation [inviteId]'s preview: the playlist as it is, with Decline and Accept. */
export const openInvitePreview = (inviteId: string): void => {
  router.push({ pathname: "/playlist-invite/[id]", params: { id: inviteId } });
};
