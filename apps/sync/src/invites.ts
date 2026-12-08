/**
 * Invites to a collaborative playlist (docs/spec.md, "Collaborative playlists", Invites): the
 * only way in. Any member invites a Wave account by its id (the invite search finds it); the
 * account sees the invite with a preview of the playlist and accepts or declines it, and the
 * member who sent it or the owner can cancel it. Each answer deletes the invite, and invites
 * never expire on their own.
 *
 * One pending invite per playlist and account (`playlist_invites`). Ending or deleting the
 * collaboration, deleting either account, or the account joining the playlist deletes it
 * (`collaborations.ts`).
 */

import type { Client, InStatement } from "@libsql/client";
import {
  type Collaboration,
  type CollaborationMember,
  MEMBER_COLUMNS,
  MEMBER_ORDER,
  collaborationMembers,
  membersFrom,
  role,
  roleOf,
} from "./collaborations.ts";
import { SYNC_TABLES, wireRow } from "./tables.ts";

/**
 * Why a request about an invite is refused:
 * - `not_member`: the one asking isn't in the playlist, or it isn't collaborative.
 * - `not_found`: the account to invite isn't on the service.
 * - `already_member`: the account is already in the playlist.
 * - `already_invited`: the account already has a pending invite to it.
 * - `not_inviter`: only the member who sent the invite, or the owner, cancels it.
 * - `no_invite`: there's no such pending invite.
 */
export type InviteRefusal =
  "not_member" | "not_found" | "already_member" | "already_invited" | "not_inviter" | "no_invite";

/** An account, as the invites show it: never its email. */
export interface InvitedAccount {
  readonly accountId: string;
  /** Null for an account the service has no name for. */
  readonly name: string | null;
  readonly photoUrl: string | null;
}

/** A pending invite a playlist sent, as its members see it. */
export interface SentInvite extends InvitedAccount {
  /** The member who sent it. */
  readonly invitedBy: string;
  readonly createdAt: number;
}

/** A pending invite the account received, with what its preview shows of the playlist. */
export interface ReceivedInvite {
  readonly playlistId: string;
  /** Null for a playlist the service holds no name for. */
  readonly playlistName: string | null;
  /** The songs in it now: entries in its list, removed ones aside. */
  readonly songCount: number;
  /** The member who sent it. */
  readonly from: InvitedAccount;
  readonly createdAt: number;
  /** The playlist's members, the owner first; none of them is the account invited. */
  readonly members: readonly CollaborationMember[];
  /** Its entries in its list, as a member's pull gives them, in their order. */
  readonly entries: readonly Readonly<Record<string, unknown>>[];
}

const ENTRIES = (() => {
  const table = SYNC_TABLES.find((candidate) => candidate.name === "playlistEntries");
  if (table === undefined) throw new Error("no table playlistEntries");
  return table;
})();

const text = (value: unknown): string | null => (typeof value === "string" ? value : null);

/** Whether [accountId] is a member of the collaborative [playlistId]. */
const MEMBER = `EXISTS (SELECT 1 FROM collaboration_members
                        WHERE playlist_id = ? AND account_id = ?)`;

/**
 * [inviterId], a member of [playlistId], invites [accountId]. Refused when the inviter isn't a
 * member, the account isn't on the service, is already a member, or is already invited.
 */
export const sendInvite = async (
  db: Client,
  playlistId: string,
  inviterId: string,
  accountId: string,
  at: number,
): Promise<InviteRefusal | null> => {
  const [inviter, account, invitee, inserted] = await db.batch(
    [
      role(playlistId, inviterId),
      { sql: "SELECT 1 FROM accounts WHERE id = ?", args: [accountId] },
      role(playlistId, accountId),
      {
        sql: `INSERT INTO playlist_invites (playlist_id, account_id, invited_by, created_at)
              SELECT ?, ?, ?, ?
              WHERE ${MEMBER}
                AND EXISTS (SELECT 1 FROM accounts WHERE id = ?)
                AND NOT ${MEMBER}
              ON CONFLICT (playlist_id, account_id) DO NOTHING`,
        args: [
          playlistId,
          accountId,
          inviterId,
          at,
          playlistId,
          inviterId,
          accountId,
          playlistId,
          accountId,
        ],
      },
    ],
    "write",
  );
  if (inserted?.rowsAffected === 1) return null;
  if (roleOf(inviter) === null) return "not_member";
  if (account?.rows.length !== 1) return "not_found";
  return roleOf(invitee) === null ? "already_invited" : "already_member";
};

/**
 * [accountId] cancels [invitedId]'s pending invite to [playlistId]: the member who sent it, or
 * the owner.
 */
export const cancelInvite = async (
  db: Client,
  playlistId: string,
  accountId: string,
  invitedId: string,
): Promise<InviteRefusal | null> => {
  const [asked, invite, deleted] = await db.batch(
    [
      role(playlistId, accountId),
      {
        sql: "SELECT invited_by FROM playlist_invites WHERE playlist_id = ? AND account_id = ?",
        args: [playlistId, invitedId],
      },
      {
        sql: `DELETE FROM playlist_invites
              WHERE playlist_id = ? AND account_id = ?
                AND (invited_by = ?
                     OR EXISTS (SELECT 1 FROM collaborations
                                WHERE playlist_id = ? AND owner_id = ?))
                AND ${MEMBER}`,
        args: [playlistId, invitedId, accountId, playlistId, accountId, playlistId, accountId],
      },
    ],
    "write",
  );
  if (deleted?.rowsAffected === 1) return null;
  if (roleOf(asked) === null) return "not_member";
  return invite?.rows.length === 1 ? "not_inviter" : "no_invite";
};

const accountOf = (
  row: Readonly<Record<string, unknown>>,
  prefix: string,
  id: unknown,
): InvitedAccount => ({
  accountId: String(id),
  name: text(row[`${prefix}name`]),
  photoUrl: text(row[`${prefix}photo_url`]),
});

/** The pending invites [playlistId] sent, oldest first, for one of its members. */
export const sentInvites = async (
  db: Client,
  playlistId: string,
  accountId: string,
): Promise<readonly SentInvite[] | "not_member"> => {
  const [asked, invites] = await db.batch(
    [
      role(playlistId, accountId),
      {
        sql: `SELECT i.account_id, i.invited_by, i.created_at, a.name, a.photo_url
              FROM playlist_invites i
              LEFT JOIN accounts a ON a.id = i.account_id
              WHERE i.playlist_id = ? AND ${MEMBER}
              ORDER BY i.created_at, i.account_id`,
        args: [playlistId, playlistId, accountId],
      },
    ],
    "read",
  );
  if (roleOf(asked) === null) return "not_member";
  return (invites?.rows ?? []).map((row) => ({
    ...accountOf(row, "", row.account_id),
    invitedBy: String(row.invited_by),
    createdAt: Number(row.created_at),
  }));
};

/**
 * [accountId]'s invites to a playlist that still takes members: its collaboration goes on and
 * its owner holds it undeleted.
 */
const RECEIVED = `FROM playlist_invites i
                  JOIN collaborations c ON c.playlist_id = i.playlist_id
                  JOIN playlists p ON p.account_id = c.owner_id AND p.id = i.playlist_id
                  WHERE i.account_id = ? AND p.deleted = 0`;

/** The invites [accountId] received, newest first, each with the playlist's preview. */
export const receivedInvites = async (
  db: Client,
  accountId: string,
): Promise<readonly ReceivedInvite[]> => {
  const [invites, members, entries] = await db.batch(
    [
      {
        sql: `SELECT i.playlist_id, i.invited_by, i.created_at, p.name AS playlist_name,
                     (SELECT count(*) FROM playlist_entries e
                      WHERE e.account_id = c.owner_id AND e.playlist_id = i.playlist_id
                        AND e.deleted = 0) AS song_count,
                     a.name AS from_name, a.photo_url AS from_photo_url
              FROM playlist_invites i
              JOIN collaborations c ON c.playlist_id = i.playlist_id
              JOIN playlists p ON p.account_id = c.owner_id AND p.id = i.playlist_id
              LEFT JOIN accounts a ON a.id = i.invited_by
              WHERE i.account_id = ? AND p.deleted = 0
              ORDER BY i.created_at DESC, i.playlist_id`,
        args: [accountId],
      },
      {
        sql: `SELECT ${MEMBER_COLUMNS}
              FROM collaborations c
              JOIN collaboration_members m ON m.playlist_id = c.playlist_id
              LEFT JOIN accounts a ON a.id = m.account_id
              WHERE c.playlist_id IN (SELECT i.playlist_id ${RECEIVED})
              ORDER BY ${MEMBER_ORDER}`,
        args: [accountId],
      },
      {
        sql: `SELECT e.* FROM playlist_entries e
              JOIN collaborations c
                ON c.playlist_id = e.playlist_id AND c.owner_id = e.account_id
              WHERE e.deleted = 0 AND e.playlist_id IN (SELECT i.playlist_id ${RECEIVED})
              ORDER BY e.playlist_id, e.order_key, e.id`,
        args: [accountId],
      },
    ],
    "read",
  );
  const membersOf = new Map(
    membersFrom(members, accountId).map((collaboration) => [
      collaboration.playlistId,
      collaboration.members,
    ]),
  );
  const entriesOf = new Map<string, Readonly<Record<string, unknown>>[]>();
  for (const row of entries?.rows ?? []) {
    const playlistId = String(row.playlist_id);
    entriesOf.set(playlistId, [...(entriesOf.get(playlistId) ?? []), wireRow(ENTRIES, row)]);
  }
  return (invites?.rows ?? []).map((row) => {
    const playlistId = String(row.playlist_id);
    return {
      playlistId,
      playlistName: text(row.playlist_name),
      songCount: Number(row.song_count),
      from: accountOf(row, "from_", row.invited_by),
      createdAt: Number(row.created_at),
      members: membersOf.get(playlistId) ?? [],
      entries: entriesOf.get(playlistId) ?? [],
    };
  });
};

/** [accountId]'s pending invite to [playlistId], when the playlist still takes members. */
const pending = (playlistId: string, accountId: string): string =>
  `SELECT i.playlist_id ${RECEIVED} AND i.playlist_id = ?`;

/**
 * [accountId] accepts its invite to [playlistId]: it joins as a member from [at], its end record
 * for the playlist goes, and so does the invite. The check and the join are one transaction, so
 * an invite cancelled or a collaboration ended meanwhile lets no one in. Answers the playlist's
 * collaboration.
 */
export const acceptInvite = async (
  db: Client,
  playlistId: string,
  accountId: string,
  at: number,
): Promise<Collaboration | "no_invite"> => {
  const valid = pending(playlistId, accountId);
  const [found] = await db.batch(
    [
      { sql: valid, args: [accountId, playlistId] },
      {
        sql: `INSERT INTO collaboration_members (playlist_id, account_id, joined_at)
              SELECT playlist_id, ?, ? FROM (${valid}) WHERE true
              ON CONFLICT (playlist_id, account_id) DO NOTHING`,
        args: [accountId, at, accountId, playlistId],
      },
      {
        sql: `DELETE FROM collaboration_ends WHERE account_id = ? AND playlist_id IN (${valid})`,
        args: [accountId, accountId, playlistId],
      },
      ...forgetInvite(playlistId, accountId),
    ],
    "write",
  );
  if (found?.rows.length !== 1) return "no_invite";
  const joined = await collaborationMembers(db, playlistId, accountId);
  // The owner ended the collaboration between the join and this read.
  return joined === "not_member" ? "no_invite" : joined;
};

/** [accountId] declines its invite to [playlistId]; no one is told. */
export const declineInvite = async (
  db: Client,
  playlistId: string,
  accountId: string,
): Promise<"no_invite" | null> => {
  const [deleted] = await db.batch(forgetInvite(playlistId, accountId), "write");
  return deleted?.rowsAffected === 1 ? null : "no_invite";
};

/** Deletes [accountId]'s invite to [playlistId], answered or no longer needed. */
export const forgetInvite = (playlistId: string, accountId: string): InStatement[] => [
  {
    sql: "DELETE FROM playlist_invites WHERE playlist_id = ? AND account_id = ?",
    args: [playlistId, accountId],
  },
];
