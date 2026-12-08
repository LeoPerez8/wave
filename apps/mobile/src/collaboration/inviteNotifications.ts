/**
 * The notification of a new invite (docs/spec.md › Collaborative playlists, Invites), apart from
 * the background check that runs it so it can be tested: while signed in to the Wave account it
 * pulls the account's invites, keeps them for the Library, and posts each new one once on this
 * device (Core's `inviteNotices`). Offline or on a failure it does nothing until the next check.
 */
import type { CollaborationService } from "@wave/client/sync/collaborationService";
import {
  inviteNotices,
  type AppLanguage,
  type InviteNotification,
  type PlaylistInvite,
} from "@wave/core";

export interface InviteNotificationPorts {
  /** The Wave account signed in (its email), or null signed out. */
  readonly account: () => Promise<string | null>;
  readonly receivedInvites: CollaborationService["receivedInvites"];
  /** Keeps [invites] as the Library's received invites of [account]. */
  readonly keep: (account: string, invites: readonly PlaylistInvite[]) => Promise<void>;
  /** What this device remembers announcing (Core's keys). */
  readonly announced: {
    readonly get: () => readonly string[];
    readonly set: (announced: readonly string[]) => void;
  };
  /** Posts [notice]; false when it wasn't (notifications off, or an app without the channel). */
  readonly post: (notice: InviteNotification) => boolean;
  readonly language: () => AppLanguage;
}

/** Pulls the account's invites and announces the new ones. */
export const announceInvites = async (ports: InviteNotificationPorts): Promise<void> => {
  const account = await ports.account();
  if (account === null) return;
  const answer = await ports.receivedInvites().catch(() => null);
  if (answer?.type !== "done") return;
  await ports.keep(account, answer.value).catch(() => {});
  const { notices, kept } = inviteNotices(answer.value, ports.announced.get(), ports.language());
  const posted = notices.filter((notice) => ports.post(notice)).map((notice) => notice.key);
  ports.announced.set([...kept, ...posted]);
};
