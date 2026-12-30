import {
  parseOpenedRecaps,
  recapId,
  storedOpenedRecaps,
  withRecapOpened,
  type RecapPeriod,
} from "@wave/core";

import { persistedSetting } from "@/lib/persistedSetting";

const sameIds = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id, index) => id === b[index]);

const dismissedRecaps = persistedSetting<readonly string[]>({
  key: "recaps.dismissed",
  read: parseOpenedRecaps,
  write: storedOpenedRecaps,
  equals: sameIds,
});

/** The dismissed ids for a new Home visit. */
export const getDismissedRecaps = dismissedRecaps.get;

/** Keeps that `period`'s Recap was dismissed, so Home stops announcing it. */
export const dismissRecap = (period: RecapPeriod): void =>
  dismissedRecaps.set(withRecapOpened(dismissedRecaps.get(), recapId(period)));
