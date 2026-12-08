/**
 * Invites to collaborative playlists (docs/spec.md, Collaborative playlists): the ones a playlist
 * sent that wait for an answer, the ones this account received, and the invite search's latest
 * answer. Each is a store the screens follow; the sync service's invite routes fill them and take
 * the answers. The received ones are the Library's: each sync cycle replaces them
 * (`startSync` reads them again from the Library store).
 */
import { makeExternalStore } from "@wave/client/externalStore";
import type { InvitePreview } from "@wave/client/db/receivedInvites";
import type { InviteSearchFound, PendingInvite } from "@wave/core";
import { useSyncExternalStore } from "react";

export type { InvitePreview };

const NO_PENDING: readonly PendingInvite[] = [];

/** The invites each playlist (by its sync id) sent that wait for an answer. */
export const pendingInvites = makeExternalStore<ReadonlyMap<string, readonly PendingInvite[]>>(
  new Map(),
);
/** The invites this account received, newest first. */
export const receivedInvites = makeExternalStore<readonly InvitePreview[]>([]);
/** The service's latest answer to the invite search (`inviteSearch.ts`); null before any. */
export const inviteSearchFound = makeExternalStore<InviteSearchFound | null>(null);

export const usePendingInvites = (syncId: string | undefined): readonly PendingInvite[] => {
  const all = useSyncExternalStore(pendingInvites.subscribe, pendingInvites.get);
  return (syncId === undefined ? undefined : all.get(syncId)) ?? NO_PENDING;
};

export const useReceivedInvites = (): readonly InvitePreview[] =>
  useSyncExternalStore(receivedInvites.subscribe, receivedInvites.get);

export const useInviteSearchFound = (): InviteSearchFound | null =>
  useSyncExternalStore(inviteSearchFound.subscribe, inviteSearchFound.get);

/**
 * Whether any received invite waits, for the dot on the Library tab, the Playlists tab and the
 * Library's Playlists entry. With [shown] false it stays false, so a tab without the dot never
 * draws again for it.
 */
export const useInvitesWaiting = (shown = true): boolean =>
  useSyncExternalStore(receivedInvites.subscribe, () => shown && receivedInvites.get().length > 0);

/** A received invite answered (accepted or declined) leaves the Library's invites at once. */
export const answerInvite = (id: string): void =>
  receivedInvites.update((list) => list.filter((invite) => invite.id !== id));
