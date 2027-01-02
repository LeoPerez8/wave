import { FOLLOWED_ARTISTS_SETTING } from "@wave/core";

import { persistedSetting } from "@/lib/persistedSetting";
import { forgetCalendarCheck } from "@/library/calendarCheck";

const followedArtists = persistedSetting<boolean>({
  key: FOLLOWED_ARTISTS_SETTING,
  synced: true,
  read: (stored) => stored !== "off",
  write: (on) => (on ? null : "off"),
  // Turned back on, Home asks for shows at once.
  onValue: (on) => {
    if (!on) forgetCalendarCheck();
  },
});
export const followedArtistsEnabled = followedArtists.get;
export const setFollowedArtistsEnabled = followedArtists.set;
export const useFollowedArtistsEnabled = followedArtists.useValue;
