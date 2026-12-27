import { collaborationStore, type CollaborationStore } from "@/collaboration/collaborationStore";
import type { PlaylistInvite } from "@wave/core";
import * as Effect from "effect/Effect";
import {
  syncCollaborativePlaylist,
  syncCycle,
  type SyncCycleInput,
  type SyncCycleResult,
} from "@wave/client/sync/syncCycle";
import {
  dismissPrivateCopyNotice,
  markCollaborationSeen,
  selectCollaborations,
  selectPrivateCopyNotices,
} from "@wave/client/db/collaborations";
import {
  forgetReceivedInvite,
  keepReceivedInvites,
  selectReceivedInvites,
  type InvitePreview,
} from "@wave/client/db/receivedInvites";
import { selectJoinedAccount } from "@wave/client/db/syncRows";
import type { CreditSplits } from "@wave/client/db/credits";
import {
  stampInheritedPlayerColours,
  stampLook,
  stampLooksKept,
  stampPreference,
} from "@wave/client/db/sync";
import { signOut } from "@wave/client/db/missingSongs";
import { type LibraryStoreAccess, LibraryStoreError } from "./libraryStoreAccess.ts";
import type { PlayChanges } from "./playStore.ts";

/** The Library store's Wave account: its sync, collaborative playlists and invites. */
export interface AccountStore {
  /** Records that the owner changed the synced preference [key] on this phone, now. */
  readonly stampPreference: (key: string) => Effect.Effect<void, LibraryStoreError>;
  /** Records that the owner saved, changed or deleted ([deleted]) the Look [id] on this phone, now. */
  readonly stampLook: (id: string, deleted: boolean) => Effect.Effect<void, LibraryStoreError>;
  /** Stamps the saved Looks of [ids] that have no stamp yet (kept before Looks synced). */
  readonly stampLooksKept: (ids: readonly string[]) => Effect.Effect<void, LibraryStoreError>;
  /**
   * Syncs the Library with the Wave account signed in (`syncCycle`): pulls,
   * pushes what changed here, and pulls again after a push. Fails where a
   * request failed; what was done by then stays done.
   */
  readonly syncWithAccount: (
    input: Omit<SyncCycleInput, "db" | "splits" | "historyChanged">,
  ) => Effect.Effect<SyncCycleResult, LibraryStoreError>;
  /**
   * Signed out: the Library leaves the account (the next sign-in joins
   * anew) and its missing songs go (`signOut`).
   */
  readonly leaveAccount: Effect.Effect<void, LibraryStoreError>;
  /**
   * Syncs the collaborative playlist [playlistId] alone, for its page in sight
   * (`syncCollaborativePlaylist`): nothing for an ordinary playlist.
   */
  readonly syncCollaborativePlaylist: (
    input: Omit<SyncCycleInput, "db" | "splits" | "historyChanged">,
    playlistId: number,
  ) => Effect.Effect<SyncCycleResult, LibraryStoreError>;
  /** The playlist [playlistId] was opened: its changed mark goes, on this device. */
  readonly markCollaborationSeen: (playlistId: number) => Effect.Effect<void, LibraryStoreError>;
  /** The playlists that became the member's own copy and whose page hasn't said so yet. */
  readonly privateCopyNotices: Effect.Effect<readonly number[], LibraryStoreError>;
  /** The page of [playlistId] said once that it is now the member's own copy. */
  readonly dismissPrivateCopyNotice: (playlistId: number) => Effect.Effect<void, LibraryStoreError>;
  /**
   * The playlist here of the collaborative playlist [syncId] (an invite just joined); null
   * while no pull has brought it.
   */
  readonly joinedPlaylistId: (syncId: string) => Effect.Effect<number | null, LibraryStoreError>;
  /** The invites the account received, newest first, each with its playlist's preview. */
  readonly receivedInvites: Effect.Effect<readonly InvitePreview[], LibraryStoreError>;
  /** The invite to the playlist [syncId] was answered: it leaves at once. */
  readonly forgetReceivedInvite: (syncId: string) => Effect.Effect<void, LibraryStoreError>;
  /**
   * Keeps [invites] as the received invites of [account] (the background check pulled them),
   * in place of the ones held; true when that changed them. Nothing is kept while the Library
   * hasn't joined [account]: its sync pulls them once it has.
   */
  readonly keepReceivedInvites: (
    account: string,
    invites: readonly PlaylistInvite[],
  ) => Effect.Effect<boolean, LibraryStoreError>;
  /** The account's collaborative playlists on this device, as their menu reads and writes them. */
  readonly collaborations: CollaborationStore<LibraryStoreError>;
}

/** The account's part of the Library store, over its shared reads and writes. */
export const accountStore = (
  { db, attempt, writeAttempt }: LibraryStoreAccess,
  {
    splits,
    historyChanged,
  }: { readonly splits: CreditSplits; readonly historyChanged: PlayChanges["historyChanged"] },
): AccountStore => {
  let checkedPlayerColours = false;
  return {
    stampPreference: (key) =>
      writeAttempt("record a preference change", () => stampPreference(db, key, Date.now())),

    stampLook: (id, deleted) =>
      writeAttempt("record a Look change", () => stampLook(db, id, deleted, Date.now())),

    stampLooksKept: (ids) =>
      writeAttempt("record the Looks kept", () => stampLooksKept(db, ids, Date.now())),

    syncWithAccount: (input) =>
      Effect.tryPromise({
        try: () => {
          if (!checkedPlayerColours) {
            stampInheritedPlayerColours(db, input.preferences.value);
            checkedPlayerColours = true;
          }
          return syncCycle({ ...input, db, splits, historyChanged: () => historyChanged() });
        },
        catch: (cause) => new LibraryStoreError({ operation: "sync with the Wave account", cause }),
      }),

    leaveAccount: writeAttempt("leave the Wave account", () => signOut(db, splits)),

    syncCollaborativePlaylist: (input, playlistId) =>
      Effect.tryPromise({
        try: () =>
          syncCollaborativePlaylist(
            { ...input, db, splits, historyChanged: () => historyChanged() },
            playlistId,
          ),
        catch: (cause) =>
          new LibraryStoreError({ operation: "sync a collaborative playlist", cause }),
      }),

    markCollaborationSeen: (playlistId) =>
      writeAttempt("mark a collaborative playlist seen", () =>
        markCollaborationSeen(db, playlistId),
      ),

    privateCopyNotices: attempt("read the private copy notices", (db) =>
      selectPrivateCopyNotices(db),
    ),

    dismissPrivateCopyNotice: (playlistId) =>
      writeAttempt("dismiss a private copy notice", () => dismissPrivateCopyNotice(db, playlistId)),

    joinedPlaylistId: (syncId) =>
      attempt(
        "read a joined playlist",
        (db) => selectCollaborations(db).find((held) => held.syncId === syncId)?.playlistId ?? null,
      ),

    receivedInvites: attempt("read the received invites", (db) => selectReceivedInvites(db)),

    forgetReceivedInvite: (syncId) =>
      writeAttempt("forget a received invite", () => {
        forgetReceivedInvite(db, syncId);
      }),

    keepReceivedInvites: (account, invites) =>
      writeAttempt("keep the received invites", () =>
        selectJoinedAccount(db) === account ? keepReceivedInvites(db, invites) : false,
      ),
    collaborations: collaborationStore(
      db,
      (operation, cause) => new LibraryStoreError({ operation, cause }),
      attempt,
    ),
  };
};
