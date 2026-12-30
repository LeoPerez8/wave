import { parseKnownRecaps, storedKnownRecaps, type RecapPeriod } from "@wave/core";

import { persistedSetting } from "@/lib/persistedSetting";

/** Qualified periods, including those still waiting for their local release date. */
export const knownRecapSetting = persistedSetting<readonly RecapPeriod[] | undefined>({
  key: "recaps.available",
  read: parseKnownRecaps,
  write: storedKnownRecaps,
  equals: (a, b) => storedKnownRecaps(a) === storedKnownRecaps(b),
});
