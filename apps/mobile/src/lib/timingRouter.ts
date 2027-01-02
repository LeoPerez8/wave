import { router as expoRouter } from "expo-router";

import { opensUnseen } from "@/motion/pageFlight";

import { noteIgnoredTap, pageKind } from "./ignoredTap";
import { abandonRest, navigateAdopting } from "./prefetchOnRest";
import { activeTiming, beginTiming, hasTimingTouch, timingLinkNavigated } from "./timing";

const destination = (href: Parameters<typeof expoRouter.push>[0]): string =>
  typeof href === "string" ? href : href.pathname;
const start = (kind: "push" | "pop" | "tab", to: string): void => {
  const active = activeTiming();
  // A link starts at its touch, before resolution or Now Playing's close; preserve that window.
  if (
    kind === "push" &&
    active !== null &&
    !hasTimingTouch() &&
    ["artistLink", "albumLink", "goToArtist"].includes(active.kind)
  )
    return;
  beginTiming(kind, to);
};
/** What a prefetch is kept by (`prefetchOnRest`): the href as the caller wrote it. */
const hrefKey = (href: Parameters<typeof expoRouter.push>[0]): string =>
  typeof href === "string" ? href : JSON.stringify(href);
/**
 * Same router API, with the navigating event's timestamp captured before dispatch. A push or a
 * tab switch adopts the screen built while the finger rested, or drops it (`navigateAdopting`).
 * A push over a page still unseen does nothing (`opensUnseen`).
 */
export const router: typeof expoRouter = {
  ...expoRouter,
  push: (...args) => {
    if (opensUnseen(hrefKey(args[0]))) {
      noteIgnoredTap("a page is still opening", pageKind(destination(args[0])));
      return;
    }
    start("push", destination(args[0]));
    const id = activeTiming()?.id;
    navigateAdopting(hrefKey(args[0]), () => {
      expoRouter.push(...args);
      timingLinkNavigated(id);
    });
  },
  navigate: (...args) => {
    start("tab", destination(args[0]));
    navigateAdopting(hrefKey(args[0]), () => expoRouter.navigate(...args));
  },
  dismissTo: (...args) => {
    start("tab", destination(args[0]));
    abandonRest();
    expoRouter.dismissTo(...args);
  },
  back: () => {
    start("pop", "Back");
    abandonRest();
    expoRouter.back();
  },
};
