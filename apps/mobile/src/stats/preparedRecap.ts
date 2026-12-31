import { recapId, type RecapPeriod } from "@wave/core";

import { appRuntime } from "@/library/runtime";

import { Stats, type LoadedRecap } from "./Stats";

let prepared: { readonly id: string; readonly recap: LoadedRecap } | undefined;
let reading = "";

/** Reads the Recap Home announces ahead of its tap, so its poster stands ready for the card. */
export const prepareRecap = (period: RecapPeriod): void => {
  const id = recapId(period);
  if (prepared?.id === id || reading === id) return;
  reading = id;
  appRuntime
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    .runPromise(Stats.use((stats) => stats.recap(period)))
    .then((recap) => {
      if (recap !== null && reading === id) prepared = { id, recap };
    })
    .catch(() => {
      // Opening it reads it again.
    })
    .finally(() => {
      if (reading === id) reading = "";
    });
};

/** The Recap [id] as it was prepared, which its screen shows while it reads it again. */
export const preparedRecap = (id: string): LoadedRecap | undefined =>
  prepared?.id === id ? prepared.recap : undefined;
