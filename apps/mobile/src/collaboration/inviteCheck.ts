/**
 * The invites part of the daily background check (`followCheckTask.ts`): the account's invites
 * pulled while signed in to the Wave account, kept for the Library, and each new one announced
 * once on this device on the Playlist invites channel (`inviteNotifications.ts`).
 */
import * as Effect from "effect/Effect";

import { persistedSetting } from "@/lib/persistedSetting";
import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { currentLocalisation } from "@/localisation/localisation";
import { WaveAccount } from "@/native/waveAccount";
import { WaveNative } from "@/native/waveNative";
import { collaborations } from "@/sync/collaborations";

import { announceInvites } from "./inviteNotifications";
import { receivedInvites } from "./invites";

const NONE: readonly string[] = [];

/** The invites this device announced (Core's `inviteNotices` keys); never synced. */
const announcedInvites = persistedSetting<readonly string[]>({
  key: "collaboration.announcedInvites",
  read: (stored) => {
    if (stored === null) return NONE;
    try {
      const list: unknown = JSON.parse(stored);
      return Array.isArray(list) ? list.filter((each) => typeof each === "string") : NONE;
    } catch {
      return NONE;
    }
  },
  write: (list) => (list.length === 0 ? null : JSON.stringify(list)),
  equals: (a, b) => a.length === b.length && a.every((each, at) => each === b[at]),
});

/** Pulls the account's invites and announces the new ones; it never fails. */
export const checkInvites = (): Promise<void> =>
  announceInvites({
    account: () =>
      WaveAccount.session().then(
        (session) => (session.status === "signedIn" ? session.account.email : null),
        () => null,
      ),
    receivedInvites: () => collaborations.receivedInvites(),
    keep: async (account, invites) => {
      const changed = await appRuntime.runPromise(
        Effect.flatMap(LibraryStore, (store) => store.keepReceivedInvites(account, invites)),
      );
      // An open Wave shows them in the Library at once.
      if (changed)
        receivedInvites.set(
          await appRuntime.runPromise(
            Effect.flatMap(LibraryStore, (store) => store.receivedInvites),
          ),
        );
    },
    announced: announcedInvites,
    post: (notice) =>
      WaveNative.postInviteNotification?.(
        notice.id,
        notice.title,
        notice.body,
        currentLocalisation().strings.collaboration.notificationChannel,
      ) ?? false,
    language: () => currentLocalisation().language,
  }).catch((error: unknown) => console.warn("[wave] The invites check failed", error));
