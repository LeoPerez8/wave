import { formatNumber } from "../formatting.ts";
import { plural } from "../plural.ts";

const n = (count: number): string => formatNumber("en", count);

/**
 * A collaborative playlist's Collaboration screen, the invite search, the Library's invites and
 * an invite's preview (docs/spec.md, Collaborative playlists).
 */
export const collaborationEn = {
  /** The screen's title, and the playlist header's members line for screen readers. */
  title: "Collaboration",
  membersButton: (count: number): string =>
    `Collaboration, ${plural("en", count, { one: "1 member", other: `${n(count)} members` })}`,
  /** Section heads, with how many. */
  members: (count: number): string => `Members · ${n(count)}`,
  invited: (count: number): string => `Pending invites · ${n(count)}`,
  invitePeople: "Invite People",
  /** A pending invite's line: who sent it. */
  invitedBy: (name: string): string => `Invited by ${name}`,
  invitedByYou: "Invited by you",
  awaitingResponse: (invitedBy: string): string => `Awaiting response · ${invitedBy}`,
  cancel: "Cancel",
  cancelLabel: (name: string): string => `Cancel ${name}'s invite`,
  /** A member's minutes, for screen readers. */
  minutesLabel: (name: string, length: string): string => `${name}, ${length} added`,
  /** The owner's way out, and another member's. */
  end: "End Collaboration",
  leave: "Leave Playlist",

  /** The invite search. */
  inviteTitle: "Invite",
  searchPlaceholder: "Search by name",
  searchHint: "Search by the Google account's name.",
  noMatch: "No one on Wave by that name.",
  invite: "Invite",
  inviteLabel: (name: string): string => `Invite ${name}`,
  alreadyInvited: "Invited",
  alreadyMember: "Member",

  /** The Library's invites, above the playlists. */
  invites: (count: number): string => `Invites · ${n(count)}`,
  viewInvite: "View",
  inviteLine: (name: string, songs: string): string => `${name} invited you · ${songs}`,
  decline: "Decline",
  accept: "Accept",
  /** What screen readers add to the Library tab and its Playlists entry while an invite waits. */
  waiting: "Invites waiting",
  /** The preview's bar. */
  invitedYou: (name: string): string => `${name} invited you`,
  gone: "This invite is no longer valid",
  /** The notification of a new invite, from the background check, and its channel. */
  invitedYouTo: (name: string, playlist: string): string => `${name} invited you to ${playlist}`,
  invitedYouToPlaylist: (name: string): string => `${name} invited you to a playlist`,
  notificationChannel: "Playlist invites",
};
