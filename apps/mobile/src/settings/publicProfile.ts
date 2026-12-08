import { persistedSetting } from "@/lib/persistedSetting";
import {
  PUBLIC_PROFILE_NOTICE_SEEN_SETTING,
  PUBLIC_PROFILE_SETTING,
  readPublicProfile,
  readPublicProfileNoticeSeen,
  writePublicProfile,
  writePublicProfileNoticeSeen,
} from "@wave/core";

/**
 * Public profile (spec #1965): whether other Wave accounts see this account's
 * name, photo and orbit. On unless the owner turned it off, here or on another phone.
 */
const publicProfile = persistedSetting<boolean>({
  key: PUBLIC_PROFILE_SETTING,
  synced: true,
  read: readPublicProfile,
  write: writePublicProfile,
});

/** Whether the account saw the one-time card about Public profile, on any phone. */
const noticeSeen = persistedSetting<boolean>({
  key: PUBLIC_PROFILE_NOTICE_SEEN_SETTING,
  synced: true,
  read: readPublicProfileNoticeSeen,
  write: writePublicProfileNoticeSeen,
});

export const publicProfileOn = publicProfile.get;

/** Whether Public profile is on; re-renders when it changes. */
export const usePublicProfile = publicProfile.useValue;

/** Calls [listener] after each change of the switch; gives the function that stops it. */
export const subscribePublicProfile = publicProfile.subscribe;

export const publicProfileNoticeSeen = noticeSeen.get;

/** Calls [listener] once the card is seen (here or synced); gives the function that stops it. */
export const subscribePublicProfileNoticeSeen = noticeSeen.subscribe;

/**
 * Answers Public profile: the switch set to [on], and the card counted as seen,
 * since whoever sets it knows the profile is shared.
 */
export const setPublicProfile = (on: boolean): void => {
  publicProfile.set(on);
  noticeSeen.set(true);
};
