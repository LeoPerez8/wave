import { partyState } from "./party";
import { revealPartyQr } from "./revealPartyQr";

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
