/**
 * Answering a received invite (docs/spec.md, Collaborative playlists, Invites), from the
 * Library's row or the invite's preview. Accept joins the playlist and syncs, so it arrives;
 * Decline tells the service no. Either way the invite leaves the Library at once. A refused or
 * failed answer says why and keeps the invite, but one the service no longer has leaves too.
 */
import { collaborationFailure } from "@wave/core";
import { Effect } from "effect";

import { LibraryStore } from "@/library/LibraryStore";
import { onPlaylistsEdited } from "@/library/playlists";
import { appRuntime } from "@/library/runtime";
import { currentLocalisation } from "@/localisation/localisation";
import { showMessage } from "@/overlay/alert";
import { collaborations } from "@/sync/collaborations";
import { syncNow } from "@/sync/startSync";

import { dropReceivedInvite } from "./invites";
import { openWhenJoined } from "./openWhenJoined";

/** How long after Accept the preview waits for a sync to bring the playlist. */
const ARRIVES_WITHIN_MS = 60_000;

export type InviteAnswer = "accept" | "decline";

/** The invite [id] leaves the Library's invites, on screen and in the Library store. */
const forget = (id: string): void => {
  dropReceivedInvite(id);
  void appRuntime
    .runPromise(
      // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
      LibraryStore.use((store) => store.forgetReceivedInvite(id)).pipe(Effect.ignore),
    )
    .catch(() => {});
};

/**
 * Sends [answer] to the invite [id] (the playlist's sync id): true once the service took it.
 * [quietWhenGone]: an invite the service no longer has leaves without a message, for the
 * preview, whose bar says so.
 */
export const sendInviteAnswer = async (
  answer: InviteAnswer,
  id: string,
  { quietWhenGone = false }: { readonly quietWhenGone?: boolean } = {},
): Promise<boolean> => {
  const result =
    answer === "accept"
      ? await collaborations.acceptInvite(id)
      : await collaborations.declineInvite(id);
  const noInvite = result.type === "refused" && result.refusal === "noInvite";
  if (result.type === "done" || noInvite) forget(id);
  if (result.type === "done") {
    if (answer === "accept") syncNow();
    return true;
  }
  if (noInvite && quietWhenGone) return false;
  const failure = collaborationFailure(answer, result, currentLocalisation().language);
  if (failure !== null) await showMessage(failure.title, failure.message);
  return false;
};

/**
 * After Accept: [open] gets the joined playlist's id here as soon as a sync brings it (at once
 * when the device has it); [late] runs when none did within a minute. Returns how to stop.
 */
export const whenInviteJoined = (
  id: string,
  open: (playlistId: number) => void,
  late: () => void,
): (() => void) =>
  openWhenJoined(
    {
      find: () =>
        appRuntime
          // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
          .runPromise(LibraryStore.use((store) => store.joinedPlaylistId(id))),
      onPlaylistsEdited,
      open,
      after: (ms, done) => {
        const timer = setTimeout(() => {
          done();
          late();
        }, ms);
        return () => clearTimeout(timer);
      },
    },
    ARRIVES_WITHIN_MS,
  );
