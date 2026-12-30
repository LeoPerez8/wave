/**
 * The daily Follows check while Wave is closed (#811): WorkManager, through
 * expo-background-task, runs the same check Home opening runs, with Core's
 * 24-hour window, and posts new shows' notifications as it does. Signed in to
 * the Wave account, it also pulls the account's invites and announces each new
 * one (`checkInvites`), and runs New releases for you's lookup when it's due
 * (`runReleasesForYou`). Its runs need any network.
 */
import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";

import { checkInvites } from "@/collaboration/inviteCheck";
import { appRuntime } from "@/library/runtime";
import { runReleasesForYou } from "@/madeForYou/releasesForYou";

import { checkFollowReleases } from "./followReleases";
import { keepSeenTickets } from "./seenTickets";

const FOLLOW_CHECK_TASK = "wave.followCheck";

// Defined as the bundle loads (index.ts imports it through services.ts), so a run that starts Wave headless
// finds it before the app's first screen, or with none.
TaskManager.defineTask(FOLLOW_CHECK_TASK, async () => {
  // Before the check saves new shows, or one found before Home first opens would count as seen.
  keepSeenTickets();
  // The invites don't wait on the releases, nor fail with them.
  const invites = checkInvites();
  // New releases for you doesn't wait on the Follows check either; its failure is its own.
  const releasesForYou = runReleasesForYou();
  try {
    await appRuntime.runPromise(checkFollowReleases(undefined, "background"));
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch (error) {
    console.warn("[wave] The daily Follows check failed", error);
    return BackgroundTask.BackgroundTaskResult.Failed;
  } finally {
    await Promise.all([invites, releasesForYou]);
  }
});

/**
 * Asks WorkManager for the daily check; once registered, asking again changes
 * nothing. It stays registered with the switch off or nothing followed: the
 * check then returns before any request.
 */
export const scheduleFollowCheck = (): void => {
  BackgroundTask.registerTaskAsync(FOLLOW_CHECK_TASK, { minimumInterval: 24 * 60 }).catch(
    (error: unknown) => console.warn("[wave] Couldn't schedule the daily Follows check", error),
  );
};
