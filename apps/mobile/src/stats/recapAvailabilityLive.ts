import * as Effect from "effect/Effect";
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { releasedRecaps, type RecapPeriod } from "@wave/core";

import { appRuntime } from "@/library/runtime";
import { freeTurnEffect, settledOrAway } from "@/lib/backgroundWork";
import { useScreenSight } from "@/lib/screenSight";
import { isScreenSettled, onScreenSettled } from "@/lib/timing";
import {
  observeRecapAvailability,
  shareRecapAvailability,
  type RecapAvailability,
} from "./recapAvailability";
import { Stats } from "./Stats";
import { knownRecapSetting } from "./knownRecaps";

let shared: Promise<RecapAvailability> | undefined;
let retained: RecapAvailability | undefined;

/** The latest answer, including the previous session's; never starts a history read. */
export const knownRecaps = (): readonly RecapPeriod[] | undefined => {
  if (retained) return retained.get();
  const eligible = knownRecapSetting.get();
  return eligible && releasedRecaps(eligible, Date.now());
};

const knownListeners = new Set<() => void>();

/** Calls [changed] when the player's lasting observer brings another answer to `knownRecaps`. */
export const onKnownRecaps = (changed: () => void): (() => void) => {
  knownListeners.add(changed);
  return () => knownListeners.delete(changed);
};

const getRecapAvailability = (): Promise<RecapAvailability> => {
  shared ??= appRuntime
    .runPromise(
      // oxlint-disable-next-line react/rules-of-hooks -- Effect service accessor, not a React hook.
      Stats.use((stats) =>
        Effect.sync(() =>
          shareRecapAvailability({
            version: stats.recapHistoryVersion,
            retained: knownRecapSetting,
            read: (now, signal) =>
              appRuntime.runPromise(stats.recaps(now, freeTurnEffect, "includePending"), {
                signal,
              }),
            schedule: (ms, run) => {
              const timer = setTimeout(run, ms);
              return () => clearTimeout(timer);
            },
          }),
        ),
      ),
    )
    .then((cache) => {
      retained = cache;
      return cache;
    })
    .catch((error: unknown) => {
      shared = undefined;
      throw error;
    });
  return shared;
};

/** One observer for the player's lifetime, including playback with the phone locked. */
export const startRecapAvailability = async (): Promise<void> => {
  const cache = await getRecapAvailability();
  observeRecapAvailability(
    cache,
    { get: settledOrAway.settled, subscribe: settledOrAway.subscribe },
    () => {
      for (const changed of knownListeners) changed();
    },
  );
};

/** Stats shares the player's answer and can request it before service startup settles. */
export const useRecapAvailability = (enabled = true): readonly RecapPeriod[] | undefined => {
  const sight = useScreenSight();
  const [value, setValue] = useState(knownRecaps);
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    let stop: (() => void) | undefined;
    getRecapAvailability()
      .then((cache) => {
        if (!current) return;
        setValue(cache.get());
        stop = observeRecapAvailability(
          cache,
          {
            get: () => sight.visible() && isScreenSettled() && AppState.currentState === "active",
            subscribe: (changed) => {
              const stops = [sight.subscribe(changed), onScreenSettled(changed)];
              const activity = AppState.addEventListener("change", changed);
              return () => {
                for (const release of stops) release();
                activity.remove();
              };
            },
          },
          () => setValue(cache.get()),
        );
      })
      .catch(() => {
        /* Keep the last usable answer; a later visit retries initialization. */
      });
    return () => {
      current = false;
      stop?.();
    };
  }, [sight, enabled]);
  return value;
};
