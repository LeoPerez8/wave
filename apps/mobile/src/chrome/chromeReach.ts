import { makeExternalStore } from "@wave/client/externalStore";

/** How far the floating chrome reaches up from the window's foot, in dp, its inset included; 0 with none. */
export const chromeReach = makeExternalStore(0);
