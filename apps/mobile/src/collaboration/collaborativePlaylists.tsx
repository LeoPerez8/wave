/**
 * A collaborative playlist's menu entries and Collaboration screen on the phone (docs/spec.md,
 * Collaborative playlists): Make Collaborative, Remove, Cancel on an invite, End Collaboration
 * and Leave Playlist. Core decides which entries show (`itemActions`) and what
 * they say (`collaborativeMenu.ts`); this asks first, sends each request through the sync service
 * (`@/sync/collaborations`), keeps what it answers in the Library store, and shows a plain
 * message when it is refused or offline.
 */
import type { CollaborativePlaylist } from "@wave/client/db/collaborations";
import {
  collaborationFailure,
  collaborativeSignInAlert,
  confirmEndCollaboration,
  confirmLeavePlaylist,
  confirmMakeCollaborative,
  confirmRemoveMember,
  type CollaborationMember,
  type CollaborationResult,
  type CollaborativeAction,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { useMemo } from "react";

import { libraryQuery, useLibraryQuery } from "@/library/hooks";
import { LibraryStore, type LibraryStoreError } from "@/library/LibraryStore";
import { playlistsChanged } from "@/library/playlists";
import { appRuntime } from "@/library/runtime";
import { currentLocalisation } from "@/localisation/localisation";
import { confirmAction, showMessage } from "@/overlay/alert";
import { followUp } from "@/overlay/overlay";
import { collaborations } from "@/sync/collaborations";
import { openWaveAccount } from "@/sync/openWaveAccount";
import { waveSignedIn } from "@/sync/waveSignedIn";

import {
  cancelPendingInvite,
  refreshCollaboration,
  type CollaborationRefreshPorts,
} from "./collaborationRefresh";
import { pendingInvites } from "./invites";
import { openCollaboration } from "./routes";

/** The playlist a collaborative entry acts on: any `PlaylistRow` will do. */
export interface CollaborativeTarget {
  readonly id: number;
  readonly name: string;
  /** The id the service knows it by. */
  readonly syncId?: string | undefined;
}

const store = <A,>(
  run: (store: LibraryStore["Service"]["collaborations"]) => Effect.Effect<A, LibraryStoreError>,
): Promise<A> =>
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  appRuntime.runPromise(LibraryStore.use((library) => run(library.collaborations)));

/** The collaborative playlists here, which `readyScreens.ts` keeps for their pages (#1352). */
export const listCollaborations = libraryQuery(
  "collaborations",
  { playlists: true },
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  LibraryStore.use((library) => library.collaborations.list),
);

const NO_COLLABORATIONS: readonly CollaborativePlaylist[] = [];

/**
 * The account's collaborative playlists on this device, by local playlist id, kept current as
 * playlists change; none while [enabled] is false (a menu that doesn't need them).
 */
export const useCollaborations = (enabled: boolean): ReadonlyMap<number, CollaborativePlaylist> => {
  const rows = useLibraryQuery(enabled ? listCollaborations : null, NO_COLLABORATIONS);
  return useMemo(
    () =>
      new Map(
        rows.flatMap((row) => (row.playlistId === null ? [] : [[row.playlistId, row] as const])),
      ),
    [rows],
  );
};

/** The playlist [id]'s collaboration as the store holds it now; null when it has none. */
const collaborationNow = async (id: number): Promise<CollaborativePlaylist | null> =>
  (await store((calls) => calls.list)).find((row) => row.playlistId === id) ?? null;

/** Says why [action] didn't happen, when [result] isn't done; true when it is. */
const done = async (
  action: CollaborativeAction,
  result: CollaborationResult<unknown>,
): Promise<boolean> => {
  const failure = collaborationFailure(action, result, currentLocalisation().language);
  if (failure === null) return true;
  await showMessage(failure.title, failure.message);
  return false;
};

/** A store write that failed after the service took the action: said as that action's failure. */
const storeFailed = (action: CollaborativeAction) => (): Promise<void> =>
  done(action, { type: "failed", status: null }).then(() => {});

/** The other members of [collaboration]: those End Collaboration and Delete count. */
export const otherMembers = (collaboration: CollaborativePlaylist | undefined): number =>
  collaboration === undefined ? 0 : collaboration.members.filter((member) => !member.self).length;

// ---------------------------------------------------------------------------
// Make Collaborative

/**
 * Make Collaborative: signed out of the Wave account, it asks to sign in (Settings › Accounts);
 * signed in, it asks first, then makes the playlist collaborative, keeps the collaboration and
 * opens Invite.
 */
export const makeCollaborativeFlow = (playlist: CollaborativeTarget): Promise<void> =>
  followUp(async () => {
    const { language } = currentLocalisation();
    const { syncId } = playlist;
    if (syncId === undefined) return;
    if (!(await waveSignedIn())) {
      if (await confirmAction(collaborativeSignInAlert(language))) openWaveAccount();
      return;
    }
    if (!(await confirmAction(confirmMakeCollaborative(playlist.name, language)))) return;
    const made = await collaborations.make(syncId);
    if (made.type !== "done") return void (await done("make", made));
    try {
      await store((calls) => calls.convert(playlist.id, made.value));
    } catch {
      return storeFailed("make")();
    } finally {
      playlistsChanged([playlist.id]);
    }
    openCollaboration(playlist.id, { invite: true });
  });

// ---------------------------------------------------------------------------
// Remove, End Collaboration and Leave Playlist

/** Remove: asks first, removes [member], and keeps the members the service lists after. */
export const removeMemberFlow = (
  playlist: CollaborativeTarget,
  member: CollaborationMember,
): Promise<void> =>
  followUp(async () => {
    const { syncId } = playlist;
    if (syncId === undefined) return;
    const { language } = currentLocalisation();
    const question = confirmRemoveMember(member.name?.trim() || null, language);
    if (!(await confirmAction(question))) return;
    const removed = await collaborations.removeMember(syncId, member.accountId);
    if (!(await done("remove", removed))) return;
    const answer = await collaborations.members(syncId);
    if (answer.type !== "done") return;
    await store((calls) => calls.keepMembers(answer.value))
      .catch(() => {})
      .finally(() => playlistsChanged([playlist.id]));
  });

/**
 * End Collaboration: asks first, saying the others keep a copy, then ends it ([onEnded]: leave
 * the Collaboration screen, which has nothing left to show).
 */
export const endCollaborationFlow = (
  playlist: CollaborativeTarget,
  onEnded?: () => void,
): Promise<void> =>
  followUp(async () => {
    const { syncId } = playlist;
    if (syncId === undefined) return;
    const others = otherMembers((await collaborationNow(playlist.id)) ?? undefined);
    const question = confirmEndCollaboration(others, currentLocalisation().language);
    if (!(await confirmAction(question))) return;
    if (!(await done("end", await collaborations.end(syncId)))) return;
    onEnded?.();
    await store((calls) => calls.forget(syncId))
      .catch(storeFailed("end"))
      .finally(() => playlistsChanged([playlist.id]));
  });

/**
 * Leave Playlist: asks first ([onConfirm] runs once confirmed: the selection bar ends selection
 * there), then leaves; the playlist goes from this phone at once ([onLeft]: leave its page) and
 * from the account's other phones at their next pull.
 */
export const leavePlaylistFlow = (
  playlist: CollaborativeTarget,
  onLeft?: () => void,
  onConfirm?: () => void,
): Promise<void> =>
  followUp(async () => {
    const { syncId } = playlist;
    if (syncId === undefined) return;
    const question = confirmLeavePlaylist(playlist.name, currentLocalisation().language);
    if (!(await confirmAction(question))) return;
    onConfirm?.();
    if (!(await done("leave", await collaborations.leave(syncId)))) return;
    try {
      await store((calls) => calls.leave(syncId));
      onLeft?.();
    } catch {
      await storeFailed("leave")();
    } finally {
      playlistsChanged();
    }
  });

// ---------------------------------------------------------------------------
// The Collaboration screen's reads and Cancel

/** What the Collaboration screen of the playlist [playlistId] reads and sends through. */
const collaborationScreenPorts = (playlistId: number): CollaborationRefreshPorts => ({
  service: collaborations,
  pending: pendingInvites,
  keepMembers: (collaboration) =>
    store((calls) => calls.keepMembers(collaboration)).finally(() =>
      playlistsChanged([playlistId]),
    ),
  failed: ({ title, message }) => void showMessage(title, message),
  language: () => currentLocalisation().language,
});

/** On opening the Collaboration screen: its members and pending invites, read again. */
export const refreshCollaborationScreen = (playlist: CollaborativeTarget): void => {
  if (playlist.syncId === undefined) return;
  void refreshCollaboration(collaborationScreenPorts(playlist.id), playlist.syncId);
};

/** Cancel on the pending invite of [accountId], without asking. */
export const cancelInviteFlow = (playlist: CollaborativeTarget, accountId: string): void => {
  if (playlist.syncId === undefined) return;
  void cancelPendingInvite(collaborationScreenPorts(playlist.id), playlist.syncId, accountId);
};
