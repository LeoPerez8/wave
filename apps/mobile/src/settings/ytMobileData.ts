import {
  SEARCH_ONLINE_SETTING,
  readYtMobileData,
  writeYtMobileData,
  ytOnlineAllowed,
  ytOnlineBlock,
  type YtOnlineBlock,
} from "@wave/core";
import { useState, useSyncExternalStore } from "react";

import { persistedSetting } from "@/lib/persistedSetting";
import { onMobileData, subscribeConnectivity } from "@/native/waveNative";

/**
 * Use mobile data for YT Music (Core's `readYtMobileData`), on by default
 * and kept on this phone where Search online was, which it replaces: on
 * Wi-Fi, Search, the album and artist pages' YT Music sections and the
 * release-date lookup go online; on mobile data only with it on.
 */
export const ytMobileData = persistedSetting<boolean>({
  key: SEARCH_ONLINE_SETTING,
  read: readYtMobileData,
  write: writeYtMobileData,
});

/**
 * Whether the view goes online on its own (Core's `ytOnlineAllowed`);
 * re-renders when the switch changes. The network is read once a visit: as
 * the view opens, when the switch changes, and when [visit] does (Search's
 * starts as typing starts in an empty field), so changing networks mid-visit
 * neither changes a page nor asks again.
 */
export const useYtOnlineAllowed = (visit: unknown = null): boolean => {
  const { mobileData, onMobileData } = useVisitNetwork(visit);
  return ytOnlineAllowed(mobileData, { onMobileData });
};

/**
 * Why Search shows nothing online while YT Music is on (Core's
 * `ytOnlineBlock`): [online] as the phone says now, mobile data read once a
 * visit as `useYtOnlineAllowed` reads it, except that a move onto mobile data
 * counts at once and for the rest of the visit: with the switch off, Search
 * stops asking as Wi-Fi drops. Null when it may go online.
 */
export const useYtOnlineBlock = (visit: unknown, online: boolean): YtOnlineBlock | null => {
  const nowOnMobileData = useSyncExternalStore(subscribeConnectivity, onMobileData);
  const { mobileData, onMobileData: visitOnMobileData } = useVisitNetwork(visit, nowOnMobileData);
  return ytOnlineBlock(mobileData, { online, onMobileData: visitOnMobileData });
};

/**
 * The switch, and whether the phone is on mobile data as read once a visit;
 * with [nowOnMobileData] true, a visit read off mobile data turns to it.
 */
const useVisitNetwork = (visit: unknown, nowOnMobileData = false) => {
  const mobileData = ytMobileData.useValue();
  const [reading, setReading] = useState(() => readNetwork(mobileData, visit));
  // Read again during the render that brings a new switch or visit. The
  // reading keeps both, so a memo (the React Compiler's included) can't cache
  // the network past them.
  if (reading.mobileData !== mobileData || reading.visit !== visit) {
    const next = readNetwork(mobileData, visit);
    setReading(next);
    return next;
  }
  if (nowOnMobileData && !reading.onMobileData) {
    const next = { ...reading, onMobileData: true };
    setReading(next);
    return next;
  }
  return reading;
};

/** The phone's network now, with the switch and visit it was read for. */
const readNetwork = (mobileData: boolean, visit: unknown) => ({
  mobileData,
  visit,
  onMobileData: onMobileData(),
});

/** Whether an automatic read may go online now, a network change since opening included. */
export const ytOnlineAllowedNow = (): boolean =>
  ytOnlineAllowed(ytMobileData.get(), { onMobileData: onMobileData() });
