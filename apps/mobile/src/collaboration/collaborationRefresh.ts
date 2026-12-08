/**
 * What the Collaboration screen reads and sends (docs/spec.md › Collaborative playlists,
 * Collaboration screen), apart from the screen so it can be tested: on opening, the members and
 * the invites waiting for an answer, read again from the service; and Cancel on an invite. The
 * screen shows what it holds until an answer comes, and keeps it when none does.
 */
import type { CollaborationService } from "@wave/client/sync/collaborationService";
import type { ExternalStore } from "@wave/client/externalStore";
import {
  collaborationFailure,
  type AppLanguage,
  type Collaboration,
  type PendingInvite,
} from "@wave/core";

export interface CollaborationRefreshPorts {
  readonly service: Pick<CollaborationService, "members" | "sentInvites" | "cancelInvite">;
  /** The invites each playlist (by sync id) sent that wait for an answer. */
  readonly pending: ExternalStore<ReadonlyMap<string, readonly PendingInvite[]>>;
  /** Keeps the members the service listed in the Library store. */
  readonly keepMembers: (collaboration: Collaboration) => Promise<void>;
  /** Shows why an action didn't happen. */
  readonly failed: (failure: { readonly title: string; readonly message: string }) => void;
  readonly language: () => AppLanguage;
}

const NO_PENDING: readonly PendingInvite[] = [];

const setPending = (
  ports: CollaborationRefreshPorts,
  syncId: string,
  update: (list: readonly PendingInvite[]) => readonly PendingInvite[],
): void =>
  ports.pending.update((all) => new Map(all).set(syncId, update(all.get(syncId) ?? NO_PENDING)));

/** Null when [work] rejects: the service out of reach the way the canvas has it. */
const settled = <T>(work: () => Promise<T>): Promise<T | null> => work().catch(() => null);

/**
 * Reads the playlist [syncId]'s members and pending invites again. Each that comes back replaces
 * what was shown; offline or failed, the screen keeps what it had and says nothing.
 */
export const refreshCollaboration = async (
  ports: CollaborationRefreshPorts,
  syncId: string,
): Promise<void> => {
  const [members, invites] = await Promise.all([
    settled(() => ports.service.members(syncId)),
    settled(() => ports.service.sentInvites(syncId)),
  ]);
  if (invites?.type === "done")
    setPending(ports, syncId, () =>
      invites.value.map(({ accountId, name, photoUrl, invitedBy }) => ({
        accountId,
        name,
        photoUrl,
        invitedBy,
      })),
    );
  if (members?.type === "done") await ports.keepMembers(members.value).catch(() => {});
};

/**
 * Cancel on the invite of [accountId] to [syncId], without asking: it leaves the list at once.
 * When the service refuses it, or the phone is offline, it comes back in its place and the reason
 * shows; an invite already gone (answered, or cancelled elsewhere) stays off.
 */
export const cancelPendingInvite = async (
  ports: CollaborationRefreshPorts,
  syncId: string,
  accountId: string,
): Promise<void> => {
  const before = ports.pending.get().get(syncId) ?? NO_PENDING;
  const place = before.findIndex((invite) => invite.accountId === accountId);
  const invite = before[place];
  setPending(ports, syncId, (list) => list.filter((each) => each.accountId !== accountId));
  const result = (await settled(() => ports.service.cancelInvite(syncId, accountId))) ?? {
    type: "failed" as const,
    status: null,
  };
  if (result.type === "done") return;
  if (result.type === "refused" && result.refusal === "noInvite") return;
  if (invite !== undefined)
    setPending(ports, syncId, (list) =>
      list.some((each) => each.accountId === accountId)
        ? list
        : [...list.slice(0, place), invite, ...list.slice(place)],
    );
  const failure = collaborationFailure("cancelInvite", result, ports.language());
  if (failure !== null) ports.failed(failure);
};
