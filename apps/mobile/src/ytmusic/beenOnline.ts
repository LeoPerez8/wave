import { useState, useSyncExternalStore } from "react";

import { online, subscribeConnectivity } from "@/native/waveNative";

/**
 * Whether the phone has been online since the screen opened: a page opened offline is read once
 * the phone is back, and one already showing neither goes nor is read again as the connection
 * drops.
 */
export const useBeenOnline = (): boolean => {
  const now = useSyncExternalStore(subscribeConnectivity, online);
  const [been, setBeen] = useState(now);
  if (now && !been) setBeen(true);
  return been || now;
};
