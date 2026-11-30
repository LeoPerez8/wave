import { rememberPathStates } from "@wave/core";
import { RouterConfigContext } from "expo-router/build/global-state/routerConfigContext";
import { LinkingContext } from "expo-router/react-navigation";
import { use } from "react";

type Reads = { getStateFromPath?: unknown } | null | undefined;
type ReadState = Parameters<typeof rememberPathStates>[0];

/** Puts the remembering form of [linking]'s path read in its place; a remembered one stays. */
const remember = (linking: Reads, where: string): void => {
  if (typeof linking?.getStateFromPath !== "function") {
    // A bundle whose expo-router moved its linking fails loudly in development (#1606).
    if (process.env.NODE_ENV !== "production")
      throw new Error(`expo-router's ${where} no longer holds getStateFromPath`);
    return;
  }
  linking.getStateFromPath = rememberPathStates(linking.getStateFromPath as ReadState);
};

/**
 * Remembers the router's path reads everywhere it reads them (`rememberPathStates`, #1486,
 * #1606). A push reads its href's state from the root's whole route config inside the navigation
 * reducer (`getNavigateAction`), and the tabs read each tab's route on every render; each read
 * builds the route config again, tens of milliseconds on the emulator. Both read the one linking
 * object the router keeps (`RouterConfigContext`, handed down as `LinkingContext`), so its read
 * is swapped there, before the first navigation. Each read still gets a state of its own.
 */
export function useRememberedPathReads(): void {
  remember(use(RouterConfigContext)?.linking, "RouterConfigContext");
  remember(use(LinkingContext).options, "LinkingContext");
}
