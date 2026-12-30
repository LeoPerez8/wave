import { parseShowStates, type BrazilState } from "@wave/core";
import { persistedSetting } from "@/lib/persistedSetting";

/** The Brazilian states shows are wanted from; none means all. Kept on this phone, never synced. */
export const showStates = persistedSetting<readonly BrazilState[]>({
  key: "settings.showStates",
  read: parseShowStates,
  write: (states) => (states.length === 0 ? null : states.join(",")),
  equals: (a, b) => a.join() === b.join(),
});
