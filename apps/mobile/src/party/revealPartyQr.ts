import { isNowPlayingShown, openNowPlaying } from "@/nowPlaying/sheet";
import { partyState, showPartyQr } from "./party";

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
