/**
 * What the Invite screen asks and sends (docs/spec.md › Collaborative playlists, Invites), apart
 * from the screen so it can be tested: the account search as the user types, asked once the
 * typing pauses, the latest answer winning; and Invite on a result, which shows as Invited at
 * once and comes back to Invite, with the reason as a toast, when the service refuses it.
 */
import type { CollaborationService } from "@wave/client/sync/collaborationService";
import type { ExternalStore } from "@wave/client/externalStore";
import {
  collaborationFailure,
  INVITE_SEARCH_DEBOUNCE_MS,
  type AppLanguage,
  type CollaborationResult,
  type InviteAccount,
  type InviteSearchFound,
  type PendingInvite,
} from "@wave/core";

export interface InviteSearchPorts {
  readonly service: Pick<CollaborationService, "searchAccounts" | "invite">;
  /** The service's latest answer to the search; null before any. */
  readonly found: ExternalStore<InviteSearchFound | null>;
  /** The invites each playlist (by sync id) sent that wait for an answer. */
  readonly pending: ExternalStore<ReadonlyMap<string, readonly PendingInvite[]>>;
  /** Shows a refusal's plain message. */
  readonly toast: (message: string) => void;
  readonly language: () => AppLanguage;
  /** Runs [run] after [ms]; the answer cancels it. */
  readonly later: (run: () => void, ms: number) => () => void;
}

export interface InviteSearch {
  /** The field now holds [text]. */
  readonly type: (text: string) => void;
  /** The screen closed: nothing more is asked, and the answer is forgotten. */
  readonly close: () => void;
}

/**
 * The account search of one Invite screen. Each pause in the typing asks the service for what
 * the field holds; an answer replaces the one shown unless a newer request's answer already
 * came. A blank field asks nothing and drops the answers still on their way. A call that throws
 * (no service, as on the canvas) changes nothing.
 */
export const inviteSearch = (ports: InviteSearchPorts): InviteSearch => {
  let cancel: (() => void) | null = null;
  let sent = 0;
  let shown = 0;
  const ask = (text: string) => {
    const request = ++sent;
    void ports.service.searchAccounts(text).then(
      (result) => {
        if (request <= shown) return;
        shown = request;
        ports.found.set(
          result.type === "done"
            ? { query: text, accounts: result.value }
            : { query: text, problem: result.type === "offline" ? "offline" : "failed" },
        );
      },
      () => {},
    );
  };
  const drop = () => {
    cancel?.();
    cancel = null;
    shown = sent;
  };
  return {
    type: (text) => {
      cancel?.();
      cancel = null;
      if (text.trim() === "") return drop();
      cancel = ports.later(() => {
        cancel = null;
        ask(text);
      }, INVITE_SEARCH_DEBOUNCE_MS);
    },
    close: () => {
      drop();
      ports.found.set(null);
    },
  };
};

const NO_PENDING: readonly PendingInvite[] = [];

const setPending = (
  ports: InviteSearchPorts,
  syncId: string,
  update: (list: readonly PendingInvite[]) => readonly PendingInvite[],
): void =>
  ports.pending.update((all) => new Map(all).set(syncId, update(all.get(syncId) ?? NO_PENDING)));

/**
 * Invite on the search's [account], sent by the member [invitedBy] to the playlist [syncId]: it
 * shows as Invited at once (and under Invited on the Collaboration screen). Already invited, it
 * stays so; refused otherwise, offline or failed, it is taken back and the reason shows.
 */
export const sendInvite = async (
  ports: InviteSearchPorts,
  syncId: string,
  account: InviteAccount,
  invitedBy: string,
): Promise<void> => {
  const { accountId, name, photoUrl } = account;
  if ((ports.pending.get().get(syncId) ?? NO_PENDING).some((each) => each.accountId === accountId))
    return;
  setPending(ports, syncId, (list) => [...list, { accountId, name, photoUrl, invitedBy }]);
  const result: CollaborationResult<null> = await ports.service
    .invite(syncId, accountId)
    .catch(() => ({ type: "failed", status: null }) as const);
  if (result.type === "done") return;
  if (result.type === "refused" && result.refusal === "alreadyInvited") return;
  setPending(ports, syncId, (list) => list.filter((each) => each.accountId !== accountId));
  const failure = collaborationFailure("sendInvite", result, ports.language());
  if (failure !== null) ports.toast(failure.message);
};
