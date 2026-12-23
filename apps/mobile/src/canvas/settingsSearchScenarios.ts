import { releaseNoticeSaid } from "./screenScenarios";
import type { UntargetedScenario } from "./scenarios";
import { typeInto } from "./typeInto";
import { waitForControl } from "./waitFor";

/** Settings' Find field. */
const field = async (): Promise<HTMLInputElement> => {
  const { findPlaceholder } = await import("@wave/core");
  const { currentLocalisation } = await import("@/localisation/localisation");
  const label = findPlaceholder("settings", currentLocalisation().language);
  return waitForControl(
    () => document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`),
    "Settings search",
  );
};

const search = (name: string, shows: string, query: string): UntargetedScenario => ({
  name,
  route: "/settings",
  target: null,
  shows,
  open: async () => {
    await releaseNoticeSaid();
    typeInto(await field(), query);
  },
});

/** Search in Settings (#2664). */
export const SETTINGS_SEARCH_SCENARIOS: readonly UntargetedScenario[] = [
  search("settings-search", "Settings searched: each setting found, with its page.", "cross"),
  search("settings-search-none", "A search no setting matches.", "zeppelin"),
];
