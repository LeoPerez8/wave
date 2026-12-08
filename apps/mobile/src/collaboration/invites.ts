/**
 * Invites to collaborative playlists (docs/spec.md, Collaborative playlists): the ones a playlist
 * sent that wait for an answer, the ones this account received, and the invite search's latest
 * answer. Each is a store the screens follow; the sync service's invite routes fill them and take
 * the answers. The received ones are the Library's: each sync cycle replaces them
 * (`startSync` reads them again from the Library store).
 */
import { makeExternalStore } from "@wave/client/externalStore";
import type { InvitePreview } from "@wave/client/db/receivedInvites";
import type { ExternalStore } from "@wave/client/externalStore";
import type { InviteSearchFound, PendingInvite } from "@wave/core";
import { useSyncExternalStore } from "react";

export type { InvitePreview };

export const NO_PENDING: readonly PendingInvite[] = [];
const NO_INVITES: readonly InvitePreview[] = [];

/** The invites each playlist (by its sync id) sent that wait for an answer. */
export const pendingInvites = makeExternalStore<ReadonlyMap<string, readonly PendingInvite[]>>(
  new Map(),
);
/**
 * The invites this account received, newest first; null until read from the Library store, as on
 * a cold start opened from an invite's notification.
 */
export const receivedInvites = makeExternalStore<readonly InvitePreview[] | null>(null);
/** The service's latest answer to the invite search (`inviteSearch.ts`); null before any. */
export const inviteSearchFound = makeExternalStore<InviteSearchFound | null>(null);

export const usePendingInvites = (syncId: string | undefined): readonly PendingInvite[] => {
  const all = useSyncExternalStore(pendingInvites.subscribe, pendingInvites.get);
  return (syncId === undefined ? undefined : all.get(syncId)) ?? NO_PENDING;
};

/** Changes the invites the playlist [syncId] sent that wait for an answer. */
export const setPending = (
  pending: ExternalStore<ReadonlyMap<string, readonly PendingInvite[]>>,
  syncId: string,
  update: (list: readonly PendingInvite[]) => readonly PendingInvite[],
): void => pending.update((all) => new Map(all).set(syncId, update(all.get(syncId) ?? NO_PENDING)));

export const useReceivedInvites = (): readonly InvitePreview[] =>
  useSyncExternalStore(receivedInvites.subscribe, () => receivedInvites.get() ?? NO_INVITES);

/**
 * The received invite [id]: undefined while the invites are still being read, null when the read
 * invites don't hold it (answered, cancelled or never there).
 */
export const receivedInvite = (id: string): InvitePreview | null | undefined => {
  const list = receivedInvites.get();
  return list === null ? undefined : (list.find((invite) => invite.id === id) ?? null);
};

export const useReceivedInvite = (id: string): InvitePreview | null | undefined =>
  useSyncExternalStore(receivedInvites.subscribe, () => receivedInvite(id));

export const useInviteSearchFound = (): InviteSearchFound | null =>
  useSyncExternalStore(inviteSearchFound.subscribe, inviteSearchFound.get);

/**
 * Whether any received invite waits, for the dot on the Library tab, the Playlists tab and the
 * Library's Playlists entry. With [shown] false it stays false, so a tab without the dot never
 * draws again for it.
 */
export const useInvitesWaiting = (shown = true): boolean =>
  useSyncExternalStore(
    receivedInvites.subscribe,
    () => shown && (receivedInvites.get()?.length ?? 0) > 0,
  );

/** The received invite [id] leaves the Library's invites at once (answered, or gone). */
export const dropReceivedInvite = (id: string): void =>
  receivedInvites.update((list) => list?.filter((invite) => invite.id !== id) ?? null);
