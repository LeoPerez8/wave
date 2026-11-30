import { PendingIntentsContext } from "expo-router/build/global-state/routingQueueContext";
import { use, useEffect } from "react";

import { timingDispatched } from "./timing";

/**
 * Stamps a step's dispatch (#1600): expo-router queues every navigation (a push, Back, a tab
 * switch) and its drainer hands the queued intents to the navigation reducer in an effect of the
 * commit that brought them. This one reads the same queue, so its effect runs in that same flush.
 * The gap from the press is the queue's render; after it come the reducer and the screen's render.
 * Renders nothing, and only itself re-renders as the queue changes.
 */
export function TimingDispatchProbe(): null {
  const intents = use(PendingIntentsContext);
  useEffect(() => {
    if (intents.length > 0) timingDispatched();
  }, [intents]);
  return null;
}
