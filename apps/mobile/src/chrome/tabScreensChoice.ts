import {
  readTabScreensChoice,
  TAB_SCREENS_CHOICES,
  writeTabScreensChoice,
  type TabScreensChoice,
} from "@wave/core";
import { Storage } from "expo-sqlite/kv-store";
import { useSyncExternalStore } from "react";

import { appLog } from "@/log/appLog";

/**
 * Settings › Developer's choice of how hidden tabs are kept (#1566), kept on this phone only and
 * read once, at start, by `TAB_SCREENS`: a change applies from the next start. It lets a release
 * that can't be swapped for another build compare the ways `docs/performance/1535-tabs-mode.md`
 * measures, on the phone itself.
 */
const CHOICE_KEY = "wave.tabs.choice";

const read = (): TabScreensChoice => {
  try {
    return readTabScreensChoice(Storage.getItemSync(CHOICE_KEY));
  } catch {
    return "default";
  }
};

/** The choice this session started with; `TAB_SCREENS` follows it. */
const atStart = read();
let chosen = atStart;
const listeners = new Set<() => void>();

/** The choice this session's hidden tabs follow. */
export const storedTabScreensChoice = (): TabScreensChoice => atStart;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const chosenNow = () => chosen;

/** The choice the next start will follow; re-renders when it changes. */
export const useTabScreensChoice = (): TabScreensChoice =>
  useSyncExternalStore(subscribe, chosenNow);

/** Keeps [choice] for the next start. */
export const setTabScreensChoice = (choice: TabScreensChoice): void => {
  if (choice === chosen) return;
  try {
    const stored = writeTabScreensChoice(choice);
    if (stored === null) Storage.removeItemSync(CHOICE_KEY);
    else Storage.setItemSync(CHOICE_KEY, stored);
  } catch (cause) {
    appLog("warn", "WaveTabs", `Hidden tabs choice not kept: ${String(cause)}`);
    return;
  }
  chosen = choice;
  appLog("info", "WaveTabs", `Hidden tabs from the next start: ${choice}`);
  for (const listener of listeners) listener();
};

/** Whether this session runs on another choice than the one the next start will follow. */
export const tabScreensChoiceWaits = (choice: TabScreensChoice): boolean => choice !== atStart;

export { TAB_SCREENS_CHOICES };
