import { isNowPlayingShown, openNowPlaying } from "@/nowPlaying/sheet";
import { partyState, showPartyQr } from "./party";

/**
 * Party Requests from the playing song's menu or its Now Playing slot: the start card, or, while
 * a party runs, its QR code back on the cover.
 */
export const openParty = (): void => {
  // The start card loads on use: Now Playing's slot and menus stay light (#48).
  if (partyState.get() === null)
    void import("./PartyStartCard").then((card) => card.openPartyStart());
  else revealPartyQr();
};

const listeners = new Set<() => void>();

/** The QR lives on the player cover, even when invoked from Queue or the mini player. */
export const revealPartyQr = (): void => {
  const party = partyState.get();
  if (!party) return;
  if (!party.qrShown) showPartyQr(true);
  for (const listener of listeners) listener();
  if (!isNowPlayingShown()) openNowPlaying();
};

export const onPartyQrRequested = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
