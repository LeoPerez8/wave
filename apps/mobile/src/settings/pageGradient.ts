import { readPageGradient, storedPageGradient, type PageGradientMode } from "@wave/core";

import { Storage } from "expo-sqlite/kv-store";

import { persistedSetting } from "@/lib/persistedSetting";

/**
 * Colour at the Top of Pages (Settings › Appearance), No colour unless the
 * owner picked Album colour or Custom colour: a subtle tint fades into the
 * ground at the top of every page (Core's `PAGE_TOP_FADE`), from the page's
 * cover or the playing song's, or on pages without a cover from the colour
 * picked for the mode (the theme choice's page-top rows, #1866).
 * Synced with the Wave account.
 */
const pageGradient = persistedSetting<PageGradientMode>({
  key: "settings.pageGradient",
  synced: true,
  read: readPageGradient,
  write: storedPageGradient,
});

// Before #3001 the page tint also controlled Now Playing. Freeze that choice
// before any edit, Look or sync pull can change the page tint. Keep an explicit
// "off" too, so a later launch never inherits the page tint again.
const PLAYER_KEY = "settings.nowPlayingColours";
const INHERITED = "settings.nowPlayingColours.inherited";
if (Storage.getItemSync(PLAYER_KEY) === null) {
  Storage.setItemSync(INHERITED, "0");
  Storage.setItemSync(PLAYER_KEY, pageGradient.get() === "off" ? "off" : "on");
}

// An older Wave may have pulled a stamp for this key but ignored its value.
// Only an inherited colour can need recovery, even if startup was offline.
export const inheritedPlayerColours = {
  cursor: () => Storage.getItemSync(INHERITED),
  advance: (cursor: string) => Storage.setItemSync(INHERITED, cursor),
  finish: () => Storage.removeItemSync(INHERITED),
};

const nowPlayingColours = persistedSetting<boolean>({
  key: PLAYER_KEY,
  synced: true,
  read: (stored) => stored === "on",
  onApplied: inheritedPlayerColours.finish,
  write: (enabled) => (enabled ? "on" : "off"),
});

export const setNowPlayingColours = (enabled: boolean): void => {
  nowPlayingColours.set(enabled);
  inheritedPlayerColours.finish();
};
export const useNowPlayingColours = nowPlayingColours.useValue;

export const setPageGradient = pageGradient.set;

/** Where pages take the tint at their top from, or "off"; re-renders open pages when it changes. */
export const usePageGradient = pageGradient.useValue;
