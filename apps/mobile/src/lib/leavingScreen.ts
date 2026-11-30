/**
 * The screen being left (#1605): the app's one `createLeavingScreen` (Core), fed by the timing
 * session's steps. A navigation's start names the screen in front (the focused route's key) as
 * leaving; its settle, cancel or dismissal lets it go. `useScreenSight` follows it, so the left
 * screen's stores and queries hold their updates while the next screen's commit is built.
 */
import { createLeavingScreen } from "@wave/core";
import { navigationRef } from "expo-router/build/global-state/navigationRef";

import { onTimingTransition } from "./timing";

export const leavingScreen = createLeavingScreen({
  frontScreen: () => {
    try {
      if (!navigationRef.isReady()) return null;
      // Typed against an empty param list (`never`); every route has a key.
      const route = navigationRef.getCurrentRoute() as { readonly key: string } | undefined;
      return route?.key ?? null;
    } catch {
      return null;
    }
  },
  later: (ms, run) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
  soon: (run) => queueMicrotask(run),
});

onTimingTransition((event) => {
  if (event.phase === "start") leavingScreen.started(event.id, event.kind);
  else leavingScreen.ended(event.id);
});
