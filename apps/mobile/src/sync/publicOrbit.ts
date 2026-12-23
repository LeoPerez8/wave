/**
 * Public profile's orbit (spec #1965): while signed in, public and its card seen, the account's
 * orbit summary goes to the sync service after the account syncs, and comes off when the profile
 * goes private or the orbit empties. Core's `publicOrbitStep` decides when it sends, removes or
 * waits; this only builds the summary when asked (`publicOrbitSummary`) and makes the call.
 */
import {
  publicOrbitSentAfter,
  publicOrbitStep,
  publicOrbitSummary,
  publicOrbitTrackIds,
  type OrbitSummary,
  type PublicOrbitSent,
  type PublicOrbitStep,
} from "@wave/core";
import { makeExternalStore } from "@wave/client/externalStore";
import type { SyncedChanges } from "@wave/client/sync/syncCycle";
import { orbitService } from "@wave/client/sync/orbitService";
import * as Effect from "effect/Effect";
import { Storage } from "expo-sqlite/kv-store";

import { readMostListenedRecently } from "@/home/mostListenedRecentlyRead";
import { namedWork } from "@/lib/stepped";
import { onDislikesSaved } from "@/library/dislikes";
import { onFavoritesSaved } from "@/library/favorites";
import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { WaveAccount } from "@/native/waveAccount";
import { onPlaysRecorded } from "@/playback/PlayHistory";
import { tasteProfile } from "@/playback/TasteProfile";
import {
  publicProfileNoticeSeen,
  publicProfileOn,
  subscribePublicProfile,
  subscribePublicProfileNoticeSeen,
} from "@/settings/publicProfile";

import { subscribeWaveSignedIn, waveSignedInNow } from "./waveSignedIn";

/** What this phone last did with the public orbit, and for which account (`PublicOrbitSent`). */
const SENT_KEY = "publicOrbit.sent";

const readSent = (account: string): PublicOrbitSent | null => {
  try {
    const stored = JSON.parse(Storage.getItemSync(SENT_KEY) ?? "null") as {
      readonly account?: unknown;
      readonly sent?: PublicOrbitSent;
    } | null;
    return stored?.account === account ? (stored.sent ?? null) : null;
  } catch {
    return null;
  }
};

const keepSent = (account: string, sent: PublicOrbitSent): void =>
  Storage.setItemSync(SENT_KEY, JSON.stringify({ account, sent }));

/** Whether the account synced since this launch's sign-in: its synced card answer is in. */
export const accountSynced = makeExternalStore(false);

/** Whether plays, stars or dislikes may have moved the summary; a launch builds it once. */
let changed = true;
let settling: Promise<void> | null = null;
let again = false;

/** The summary the account's orbit, taste and dislikes make now; null without an orbit. */
const build = (now: number) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    // The songs played most, explicit or not: what this phone shares is what it played.
    const orbit = yield* readMostListenedRecently(store, now, false);
    const taste = yield* tasteProfile;
    if (taste === null) return yield* Effect.fail(new Error("no taste profile"));
    const dislikes = yield* store.listDislikes;
    const sources = { at: now, orbit, taste, dislikes };
    const tracks = yield* store.orbitTracks(publicOrbitTrackIds(sources));
    return publicOrbitSummary(sources, tracks);
  }).pipe(namedWork("Public orbit"));

/** One step for the signed-in [account] (`publicOrbitStep`): builds when asked, then calls. */
const settleOnce = async (account: string): Promise<void> => {
  const input = {
    signedIn: true,
    publicProfile: publicProfileOn(),
    noticeSeen: publicProfileNoticeSeen(),
    sent: readSent(account),
    changed,
    now: Date.now(),
  };
  let step: PublicOrbitStep = publicOrbitStep(input);
  if (step.kind === "build") {
    changed = false;
    const summary: OrbitSummary | null = await appRuntime.runPromise(build(input.now));
    step = publicOrbitStep({ ...input, summary });
  }
  if (step.kind === "wait" || step.kind === "build") return;
  const service = orbitService(WaveAccount);
  const result = step.kind === "put" ? await service.put(step.summary) : await service.remove();
  // A summary the service refuses waits the hour, then goes out again (`publicOrbitSentAfter`).
  if (result.type === "done" || result.type === "refused")
    keepSent(account, publicOrbitSentAfter(step, result.type));
  else changed = true;
  if (result.type === "refused") {
    console.warn("[wave] The sync service refused the public orbit", { refusal: result.refusal });
  }
};

/** Brings the service's copy of the public orbit up to date; one at a time, the last ask after. */
const settle = (): void => {
  if (settling !== null) {
    again = true;
    return;
  }
  settling = (async () => {
    do {
      again = false;
      if (waveSignedInNow() !== true) return;
      const session = await WaveAccount.session().catch(() => null);
      if (session?.status !== "signedIn") return;
      await settleOnce(session.account.email).catch((error: unknown) => {
        changed = true;
        console.warn("[wave] Couldn't bring the public orbit up to date", error);
      });
    } while (again);
  })().finally(() => {
    settling = null;
  });
};

/** The account finished a sync that pulled [changes]: the summary may go up now. */
export const publicOrbitSynced = (changes: SyncedChanges): void => {
  if (
    changes.plays ||
    changes.playRemovals ||
    changes.favorites ||
    changes.dislikes ||
    changes.library
  )
    changed = true;
  accountSynced.set(true);
  settle();
};

let started = false;

/**
 * Follows what moves the public orbit: plays, stars and dislikes made here, the switch and the
 * card (here or synced). The app's root calls it with `startSync`; safe to call repeatedly.
 */
export const startPublicOrbit = (): void => {
  if (started) return;
  started = true;
  const moved = (): void => {
    changed = true;
  };
  onPlaysRecorded((what) => {
    if (what !== "started") moved();
  });
  onFavoritesSaved(moved);
  onDislikesSaved(moved);
  // Turned off, here or on another phone, the summary comes off at once; turned on, it's built.
  subscribePublicProfile(() => {
    moved();
    settle();
  });
  subscribePublicProfileNoticeSeen(settle);
  subscribeWaveSignedIn(() => {
    if (waveSignedInNow() !== true) accountSynced.set(false);
  });
};
