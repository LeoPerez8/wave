/**
 * Party requests on the owner's phone (docs/spec.md, Party requests; ideas round 3, #48): the
 * party running, its waiting requests and who asked for each approved song. Core decides
 * (`party.ts`); this store only carries the night. The phone's local server, its Wi-Fi reading
 * and the requests' notification are native work at the edge (`partyServer.ts`).
 */
import {
  PARTY_REQUESTS_PER_GUEST,
  partyCanStart,
  partyInsertIndex,
  type PartyNetwork,
  type NowPlayingScreen,
  type PartyRequest,
  type UpNextPlace,
} from "@wave/core";
import { makeExternalStore } from "@wave/client/externalStore";
import { createContext, useSyncExternalStore } from "react";

/** The player can stay mounted behind the Queue. Null when collapsed or showing lyrics. */
export const PartyCoverScreen = createContext<NowPlayingScreen | null>(null);

/** A request as the Queue shows it: the song, and who asked. */
export interface PartyRequestShown extends PartyRequest {
  readonly token: string;
  readonly artwork: string | null;
  /** What the owner sees: the typed name or "Guest 3". */
  readonly guest: string;
  /** How many more guests asked for it after the first. */
  readonly more: number;
  /** Puts the song in Up Next (Play Next): a Library song or a YT Music stream. */
  readonly queue: (at: UpNextPlace) => Promise<void>;
}

/** A party under way. */
export interface PartyOn {
  /** The page's address, as the QR code holds it. */
  readonly address: string;
  readonly network: Exclude<PartyNetwork, { kind: "none" }>;
  readonly approveEach: boolean;
  readonly perGuest: number;
  readonly waiting: readonly PartyRequestShown[];
  /** Who asked for each approved song, by its Up Next entry key: the guest's id and name. */
  readonly approved: ReadonlyMap<
    string,
    { readonly guestId: string; readonly guest: string; readonly requestId?: string }
  >;
  /** Requests so far, and how many of them played: the end's summary. */
  readonly requested: number;
  readonly played: number;
  /** Now Playing's cover shows the QR code (on start, and from the pill). */
  readonly qrShown: boolean;
}

/** The party running, or null. */
export const partyState = makeExternalStore<PartyOn | null>(null);

export const useParty = (): PartyOn | null =>
  useSyncExternalStore(partyState.subscribe, partyState.get);

/** The start card's choices, kept for the next party. */
export const partySettings = makeExternalStore<{
  readonly approveEach: boolean;
  readonly perGuest: number;
}>({ approveEach: true, perGuest: PARTY_REQUESTS_PER_GUEST.default });

export const usePartySettings = () =>
  useSyncExternalStore(partySettings.subscribe, partySettings.get);

/** Starts a party on [network] with the card's choices; the QR code takes the cover. */
export const startParty = (network: PartyNetwork, code: string, port: number): void => {
  if (!partyCanStart(network) || network.kind === "none") return;
  const { approveEach, perGuest } = partySettings.get();
  partyState.set({
    address: `http://${network.address}:${port}/f/${code}`,
    network,
    approveEach,
    perGuest,
    waiting: [],
    approved: new Map(),
    requested: 0,
    played: 0,
    qrShown: true,
  });
};

export const showPartyQr = (shown: boolean): void =>
  partyState.update((party) => (party === null ? party : { ...party, qrShown: shown }));

/** A guest's request reached the phone. */
export const receivePartyRequest = (request: PartyRequestShown): void =>
  partyState.update((party) =>
    party === null
      ? party
      : { ...party, waiting: [...party.waiting, request], requested: party.requested + 1 },
  );

/** Drops a waiting request. */
export const declinePartyRequest = (id: string): void =>
  partyState.update((party) =>
    party === null ? party : { ...party, waiting: party.waiting.filter((each) => each.id !== id) },
  );

/**
 * Where [request] goes in Up Next, given the Up Next keys from the start: after the approved
 * requests, guests taking turns (Core's `partyInsertIndex`).
 */
export const partyApprovedPlace = (
  party: PartyOn,
  upNextKeys: readonly string[],
  guestId: string,
): number =>
  partyInsertIndex(
    upNextKeys.map((key) => party.approved.get(key)?.guestId ?? null),
    guestId,
  );

/** Marks [request] approved under the Up Next entry [key] the queue gave it. */
export const approvedPartyRequest = (request: PartyRequestShown, key: string): void =>
  partyState.update((party) => {
    if (party === null) return party;
    const approved = new Map(party.approved);
    approved.set(key, { guestId: request.guestId, guest: request.guest, requestId: request.id });
    return {
      ...party,
      waiting: party.waiting.filter((each) => each.id !== request.id),
      approved,
    };
  });

/** Ends the party: waiting requests are dropped, approved songs stay in Up Next. */
export const endParty = (): { requested: number; played: number } | null => {
  const party = partyState.get();
  if (party === null) return null;
  partyState.set(null);
  return { requested: party.requested, played: party.played };
};
