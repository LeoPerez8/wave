/**
 * Invites to collaborative playlists (docs/spec.md, Collaborative playlists): the ones a playlist
 * sent that wait for an answer, the ones this account received, and the Wave accounts the invite
 * search looks through. Each is a store the screens follow; the sync service's invite routes fill
 * them and take the answers.
 */
import { makeExternalStore } from "@wave/client/externalStore";
import type { PlaylistEntryRow } from "@wave/client";
import type { CollaborationMember, InviteAccount, PendingInvite, ReceivedInvite } from "@wave/core";
import { useSyncExternalStore } from "react";

/** A received invite with what its preview shows of the playlist. */
export interface InvitePreview extends ReceivedInvite {
  readonly artworkPaths: readonly string[];
  readonly durationMs: number;
  /** The playlist's members as the service lists them, the sender among them. */
  readonly members: readonly CollaborationMember[];
  readonly entries: readonly PlaylistEntryRow[];
}

const NO_PENDING: readonly PendingInvite[] = [];

/** The invites each playlist (by its sync id) sent that wait for an answer. */
export const pendingInvites = makeExternalStore<ReadonlyMap<string, readonly PendingInvite[]>>(
  new Map(),
);
/** The invites this account received, newest first. */
export const receivedInvites = makeExternalStore<readonly InvitePreview[]>([]);
/** The Wave accounts the invite search finds people in. */
export const inviteAccounts = makeExternalStore<readonly InviteAccount[]>([]);

export const usePendingInvites = (syncId: string | undefined): readonly PendingInvite[] => {
  const all = useSyncExternalStore(pendingInvites.subscribe, pendingInvites.get);
  return (syncId === undefined ? undefined : all.get(syncId)) ?? NO_PENDING;
};

export const useReceivedInvites = (): readonly InvitePreview[] =>
  useSyncExternalStore(receivedInvites.subscribe, receivedInvites.get);

export const useInviteAccounts = (): readonly InviteAccount[] =>
  useSyncExternalStore(inviteAccounts.subscribe, inviteAccounts.get);

const setPending = (
  syncId: string,
  update: (list: readonly PendingInvite[]) => readonly PendingInvite[],
) =>
  pendingInvites.update((all) => new Map(all).set(syncId, update(all.get(syncId) ?? NO_PENDING)));

/** [account] is invited to the playlist [syncId] by [invitedBy]. */
export const inviteAccount = (syncId: string, account: InviteAccount, invitedBy: string): void =>
  setPending(syncId, (list) =>
    list.some((each) => each.accountId === account.accountId)
      ? list
      : [...list, { ...account, invitedBy }],
  );

/** The pending invite of [accountId] to [syncId] is cancelled. */
export const cancelInvite = (syncId: string, accountId: string): void =>
  setPending(syncId, (list) => list.filter((each) => each.accountId !== accountId));

/** A received invite answered (accepted or declined) leaves the Library's invites. */
export const answerInvite = (id: string): void =>
  receivedInvites.update((list) => list.filter((invite) => invite.id !== id));
