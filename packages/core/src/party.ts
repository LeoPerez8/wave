/**
 * Party requests (docs/spec.md, Party requests; ideas round 3, #48): guests on the owner's Wi-Fi
 * open a local page served by the phone and request songs from the Library, and from YT Music
 * while it's on. The owner approves each (on by default), and approved songs go first in Up Next,
 * guests taking turns. These are the decisions; the phone's server and the app only carry them.
 */

/** How many requests one guest may have waiting, by default and at most. */
export const PARTY_REQUESTS_PER_GUEST = { default: 3, choices: [1, 2, 3] } as const;

/** Waiting requests across every guest before the page asks them to wait. */
export const PARTY_WAITING_LIMIT = 30;

/** A request nobody answered for this long didn't get in. */
export const PARTY_REQUEST_EXPIRES_MS = 20 * 60_000;

/** A song played this recently says so on the guest's page ("Played 12 min ago"). */
export const PARTY_RECENT_MS = 30 * 60_000;

/** Where a requested song comes from: the Library's files, or YT Music's streams. */
export type PartySongSource = "library" | "ytMusic";

/** Someone at the party: a random id kept in their browser, and the name they typed, if any. */
export interface PartyGuest {
  readonly id: string;
  readonly name: string | null;
  /** In the order guests first asked: Guest 1, Guest 2… for those without a name. */
  readonly number: number;
}

/** A request waiting for the owner. */
export interface PartyRequest {
  readonly id: string;
  /** The queue's track id (`library:…` or a YT Music id). */
  readonly trackId: string;
  readonly title: string;
  readonly credit: string;
  readonly source: PartySongSource;
  /** Who asked first. */
  readonly guestId: string;
  /** Who asked for the same song after them, in order: their "+1". */
  readonly plusOnes: readonly string[];
  readonly at: number;
}

/** A guest's name as the owner sees it: what they typed, or "Guest 3". */
export const partyGuestName = (guest: PartyGuest, numbered: (number: number) => string): string => {
  const typed = guest.name?.trim() ?? "";
  return typed === "" ? numbered(guest.number) : typed;
};

/** A typed name keeps its first 24 characters, as plain text. */
export const partyCleanName = (typed: string): string | null => {
  const clean = typed
    .replace(/\s+/gu, " ")
    .replace(/[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "")
    .trim();
  return clean === "" ? null : [...clean].slice(0, 24).join("");
};

/**
 * Where an approved request goes in Up Next. [upNext] says, for each Up Next song from the start,
 * which guest's request it was (null for the owner's own songs). Approved requests sit together
 * at the start; inside them the guests take turns, each guest's next song a round later than
 * their last, so one guest can't fill the queue alone.
 */
export const partyInsertIndex = (upNext: readonly (string | null)[], guestId: string): number => {
  let block = 0;
  while (block < upNext.length && upNext[block] !== null) block++;
  const rounds = new Map<string, number>();
  const roundOf: number[] = [];
  for (let i = 0; i < block; i++) {
    const guest = upNext[i]!;
    const round = rounds.get(guest) ?? 0;
    roundOf.push(round);
    rounds.set(guest, round + 1);
  }
  const mine = rounds.get(guestId) ?? 0;
  const after = roundOf.findIndex((round) => round > mine);
  return after === -1 ? block : after;
};

/** What a song on the guest's page offers, or says, before they tap it. */
export type PartySongState =
  | { readonly kind: "request"; readonly playedAgoMs: number | null }
  | { readonly kind: "plusOne"; readonly requestId: string }
  | { readonly kind: "yours"; readonly requestId: string }
  | { readonly kind: "queued"; readonly position: number }
  | { readonly kind: "playing" };

/**
 * A song's state on a guest's page: playing, queued at its place in Up Next (1-based), already
 * requested by someone else (a +1 joins theirs) or by them, or free to request. A song played in
 * the last 30 minutes can still be requested and says how long ago it played.
 */
export const partySongState = (
  trackId: string,
  guestId: string,
  party: {
    readonly playing: string | null;
    readonly upNext: readonly string[];
    readonly waiting: readonly PartyRequest[];
    /** When each song last played, by track id. */
    readonly playedAt: ReadonlyMap<string, number>;
    readonly now: number;
  },
): PartySongState => {
  if (party.playing === trackId) return { kind: "playing" };
  const queued = party.upNext.indexOf(trackId);
  if (queued !== -1) return { kind: "queued", position: queued + 1 };
  const open = party.waiting.find((request) => request.trackId === trackId);
  if (open !== undefined)
    return open.guestId === guestId || open.plusOnes.includes(guestId)
      ? { kind: "yours", requestId: open.id }
      : { kind: "plusOne", requestId: open.id };
  const played = party.playedAt.get(trackId);
  const ago = played === undefined ? null : party.now - played;
  return { kind: "request", playedAgoMs: ago !== null && ago < PARTY_RECENT_MS ? ago : null };
};

/** Whether a guest's new request gets in line, or why it waits. */
export type PartyAccept = "accepted" | "guestLimit" | "partyFull";

export const partyAccept = (
  guestId: string,
  waiting: readonly PartyRequest[],
  perGuest: number,
): PartyAccept => {
  if (waiting.length >= PARTY_WAITING_LIMIT) return "partyFull";
  const theirs = waiting.filter((request) => request.guestId === guestId).length;
  return theirs >= perGuest ? "guestLimit" : "accepted";
};

/** A vote belongs to the first request. It never consumes a second waiting slot. */
export const partySubmit = (
  candidate: PartyRequest,
  party: {
    readonly waiting: readonly PartyRequest[];
    readonly perGuest: number;
    readonly playing: string | null;
    readonly upNext: readonly string[];
  },
) => {
  const state = partySongState(candidate.trackId, candidate.guestId, {
    ...party,
    playedAt: new Map(),
    now: candidate.at,
  });
  if (state.kind === "plusOne") {
    const first = party.waiting.find((each) => each.id === state.requestId)!;
    return {
      kind: "vote",
      request: { ...first, plusOnes: [...first.plusOnes, candidate.guestId] },
    } as const;
  }
  if (state.kind !== "request") return state;
  return { kind: partyAccept(candidate.guestId, party.waiting, party.perGuest) } as const;
};

/** The waiting requests still open at [now], and those that expired unanswered. */
export const partyExpire = (
  waiting: readonly PartyRequest[],
  now: number,
): { readonly open: readonly PartyRequest[]; readonly expired: readonly PartyRequest[] } => ({
  open: waiting.filter((request) => now - request.at < PARTY_REQUEST_EXPIRES_MS),
  expired: waiting.filter((request) => now - request.at >= PARTY_REQUEST_EXPIRES_MS),
});

/** The minutes a time ago reads as on a page, at least 1. */
export const partyMinutesAgo = (ms: number): number => Math.max(1, Math.round(ms / 60_000));

/** What the network lets a party do: the phone's Wi-Fi or its own hotspot, or nothing. */
export type PartyNetwork =
  | { readonly kind: "wifi"; readonly name: string | null; readonly address: string }
  | { readonly kind: "hotspot"; readonly address: string }
  | { readonly kind: "none" };

/** A party can start only on a Wi-Fi or the phone's own hotspot: guests need the same network. */
export const partyCanStart = (network: PartyNetwork): boolean => network.kind !== "none";

/** What the night's end says: how many songs were requested and how many of those played. */
export interface PartySummary {
  readonly requested: number;
  readonly played: number;
}

export const partySummary = (
  events: readonly { readonly kind: "requested" | "played" }[],
): PartySummary => ({
  requested: events.filter((event) => event.kind === "requested").length,
  played: events.filter((event) => event.kind === "played").length,
});
