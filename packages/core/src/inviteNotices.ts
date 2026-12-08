/**
 * The notification of a new invite to a collaborative playlist (docs/spec.md, Collaborative
 * playlists, Invites): the background check pulls the account's invites and announces each one
 * once on this device.
 */
import type { PlaylistInvite } from "./collaborationRequests.ts";
import { inviteSender } from "./collaborationScreen.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";

/** What an invite's notification tells of it. */
export type AnnouncedInvite = Pick<
  PlaylistInvite,
  "playlistId" | "playlistName" | "songCount" | "from" | "createdAt"
>;

/**
 * One invite's notification; [id] is the invite's (its playlist's), which a tap opens, and [key]
 * what the device remembers once it is posted.
 */
export interface InviteNotification {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly body: string;
}

/**
 * An invite as this device remembers announcing it: the playlist and when it was sent, so one
 * declined or cancelled and sent again later is announced again.
 */
const announcedKey = (invite: AnnouncedInvite): string =>
  `${invite.playlistId}@${invite.createdAt}`;

/**
 * The notifications for the [invites] waiting, as the service lists them, that [announced]
 * (what this device remembers announcing) doesn't hold yet; and [kept], what it still remembers
 * of the invites that wait, so an invite that left is forgotten. The device then remembers
 * [kept] with the key of each notice it posted.
 */
export const inviteNotices = (
  invites: readonly AnnouncedInvite[],
  announced: readonly string[],
  language: AppLanguage = "en",
): { readonly notices: readonly InviteNotification[]; readonly kept: readonly string[] } => {
  const { collaboration: t, library } = catalogueOf(language);
  const held = new Set(announced);
  const notices = invites
    .filter((invite) => !held.has(announcedKey(invite)))
    .map((invite): InviteNotification => {
      const playlist = invite.playlistName?.trim() ?? "";
      const sender = inviteSender(
        {
          id: invite.playlistId,
          playlistName: playlist,
          songCount: invite.songCount,
          from: invite.from,
        },
        language,
      );
      return {
        id: invite.playlistId,
        key: announcedKey(invite),
        title: playlist === "" ? t.invitedYouToPlaylist(sender) : t.invitedYouTo(sender, playlist),
        body: library.songCount(invite.songCount),
      };
    });
  const kept = [...new Set(invites.map(announcedKey).filter((key) => held.has(key)))];
  return { notices, kept };
};
