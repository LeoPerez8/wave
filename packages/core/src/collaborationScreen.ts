/**
 * A collaborative playlist's Collaboration screen (docs/spec.md, Collaborative playlists): each
 * member with the minutes of the songs they added that are still in it, the pending invites, the
 * invite search's rows, and the Library's invites.
 */
import type { CollaborationMember } from "./collaborationRequests.ts";
import { collaborativeMemberRows, type CollaborativeMemberRow } from "./collaborativeMenu.ts";
import { entryAdder, type EntryAdder } from "./collaborativePage.ts";
import { foldAccentsAndCase } from "./library.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";
import type { QueueContext } from "./queue.ts";
import { listDuration } from "./time.ts";

/**
 * What a playlist entry counts with: who added it, its length (null when unknown), and when it was
 * last removed and restored.
 */
export interface ContributedEntry {
  readonly addedBy?: string | null | undefined;
  readonly durationMs: number | null;
  readonly removedAt?: number | null | undefined;
  readonly restoredAt?: number | null | undefined;
}

/** Still in the playlist: never removed, or restored after its last removal. */
const isLive = ({ removedAt, restoredAt }: ContributedEntry): boolean =>
  removedAt == null || (restoredAt != null && restoredAt > removedAt);

/**
 * The milliseconds each account added among [entries]: only the songs still in the playlist count,
 * and an entry of unknown length, or with no adder, adds nothing.
 */
export const memberContributions = (
  entries: readonly ContributedEntry[],
): ReadonlyMap<string, number> => {
  const totals = new Map<string, number>();
  for (const entry of entries) {
    const { addedBy, durationMs } = entry;
    if (!isLive(entry) || addedBy == null || durationMs === null || !(durationMs > 0)) continue;
    totals.set(addedBy, (totals.get(addedBy) ?? 0) + durationMs);
  }
  return totals;
};

/** A member's minutes: "0 min" for none, else the length as a list's ("42 min", "1 h 12 min"). */
export const contributionLength = (ms: number, language: AppLanguage = "en"): string => {
  const text = catalogueOf(language).library;
  return listDuration(ms, text) ?? text.minutes(0);
};

/** One member's row: the Members row and their minutes. */
export interface CollaborationMemberRow extends CollaborativeMemberRow {
  /** The member the row shows, for what acts on them (Remove). */
  readonly member: CollaborationMember;
  readonly minutes: string;
  /** For screen readers: the name and the minutes. */
  readonly label: string;
}

/**
 * The members, the owner first and then the others in the order they joined, each with their
 * minutes. An account in [contributions] that isn't a member shows nowhere.
 */
export const collaborationMemberRows = (
  members: readonly CollaborationMember[],
  contributions: ReadonlyMap<string, number>,
  { owned }: { readonly owned: boolean },
  language: AppLanguage = "en",
): CollaborationMemberRow[] => {
  const t = catalogueOf(language).collaboration;
  const ordered = [...members].sort(
    (a, b) => Number(b.owner) - Number(a.owner) || a.joinedAt - b.joinedAt,
  );
  return collaborativeMemberRows(ordered, { owned }, language).map((row, index) => {
    const minutes = contributionLength(contributions.get(row.accountId) ?? 0, language);
    return { ...row, member: ordered[index]!, minutes, label: t.minutesLabel(row.name, minutes) };
  });
};

/** A Wave account as the invite search finds it. */
export interface InviteAccount {
  readonly accountId: string;
  readonly name: string | null;
  readonly photoUrl: string | null;
}

/** An invite a playlist sent that hasn't been answered yet. */
export interface PendingInvite extends InviteAccount {
  /** The member who sent it. */
  readonly invitedBy: string;
}

const initialOf = (name: string | null): string => {
  const first = name?.trim()[Symbol.iterator]().next().value;
  return first === undefined ? "?" : first.toLocaleUpperCase();
};

/** One pending invite's row. */
export interface PendingInviteRow {
  readonly accountId: string;
  readonly initial: string;
  readonly photoUrl: string | null;
  readonly name: string;
  /** "Invited by Leo". */
  readonly line: string;
  /** Who sent it and the owner can cancel it. */
  readonly cancellable: boolean;
}

/** The pending invites, the one who sent each named from [members]. */
export const pendingInviteRows = (
  invites: readonly PendingInvite[],
  members: readonly CollaborationMember[],
  language: AppLanguage = "en",
): PendingInviteRow[] => {
  const { collaboration: t, collaborativeMenu } = catalogueOf(language);
  const self = members.find((member) => member.self);
  const owner = self?.owner === true;
  return invites.map((invite) => {
    const sender = members.find((member) => member.accountId === invite.invitedBy);
    const senderName = sender?.name?.trim() || collaborativeMenu.noName;
    const name = invite.name?.trim() || collaborativeMenu.noName;
    return {
      accountId: invite.accountId,
      initial: initialOf(invite.name),
      photoUrl: invite.photoUrl,
      name,
      line: sender?.self === true ? t.invitedByYou : t.invitedBy(senderName),
      cancellable: owner || (self !== undefined && invite.invitedBy === self.accountId),
    };
  });
};

/** What the invite search offers each account. */
export type InviteState = "invite" | "invited" | "member";

export interface InviteSearchRow {
  readonly accountId: string;
  readonly initial: string;
  readonly photoUrl: string | null;
  readonly name: string;
  readonly state: InviteState;
}

/**
 * The accounts whose name holds every word of [query] (accents and case aside), in [accounts]'
 * order, each with what can be done: Invite, or already Invited or a Member. The one searching
 * isn't listed, and an empty query finds no one.
 */
export const inviteSearchRows = (
  query: string,
  accounts: readonly InviteAccount[],
  {
    members,
    invites,
  }: {
    readonly members: readonly CollaborationMember[];
    readonly invites: readonly PendingInvite[];
  },
): InviteSearchRow[] => {
  const words = foldAccentsAndCase(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const self = members.find((member) => member.self)?.accountId;
  const memberIds = new Set(members.map((member) => member.accountId));
  const invitedIds = new Set(invites.map((invite) => invite.accountId));
  return accounts.flatMap((account) => {
    if (account.accountId === self || account.name === null) return [];
    const name = account.name.trim();
    const folded = foldAccentsAndCase(name);
    if (!words.every((word) => folded.includes(word))) return [];
    const state: InviteState = memberIds.has(account.accountId)
      ? "member"
      : invitedIds.has(account.accountId)
        ? "invited"
        : "invite";
    return [
      {
        accountId: account.accountId,
        initial: initialOf(name),
        photoUrl: account.photoUrl,
        name,
        state,
      },
    ];
  });
};

/**
 * The latest answer the service gave the invite search, for the [query] it was sent: the
 * accounts it found, or that the phone was offline or the search failed.
 */
export type InviteSearchFound =
  | { readonly query: string; readonly accounts: readonly InviteAccount[] }
  | { readonly query: string; readonly problem: "offline" | "failed" };

/** How long the invite search waits after the last keystroke before it asks the service. */
export const INVITE_SEARCH_DEBOUNCE_MS = 300;

/** What the Invite screen shows under its field: the rows, or one quiet line, or nothing yet. */
export interface InviteSearchView {
  readonly rows: InviteSearchRow[];
  readonly line: string | null;
}

/**
 * The Invite screen for [query] with the service's latest answer [found] (null before any): a
 * blank query says what it finds; the answer's accounts that hold every word typed since show
 * with what can be done; "No one on Wave by that name" only once the service answered for the
 * query as typed; offline or failed, the reason, as a quiet line.
 */
export const inviteSearchView = (
  query: string,
  found: InviteSearchFound | null,
  people: {
    readonly members: readonly CollaborationMember[];
    readonly invites: readonly PendingInvite[];
  },
  language: AppLanguage = "en",
): InviteSearchView => {
  const { collaboration: t, collaborativeMenu } = catalogueOf(language);
  const asked = foldAccentsAndCase(query).trim();
  if (asked === "") return { rows: [], line: t.searchHint };
  if (found === null) return { rows: [], line: null };
  if ("problem" in found) return { rows: [], line: collaborativeMenu.why[found.problem] };
  const rows = inviteSearchRows(query, found.accounts, people);
  const answered = foldAccentsAndCase(found.query).trim() === asked;
  return { rows, line: rows.length === 0 && answered ? t.noMatch : null };
};

/** An invite this account received, as the Library lists it. */
export interface ReceivedInvite {
  readonly id: string;
  readonly playlistName: string;
  readonly songCount: number;
  readonly from: InviteAccount;
}

/** Who sent [invite], by their first name ("Ana"); "No name" when the service keeps none. */
export const inviteSender = (invite: ReceivedInvite, language: AppLanguage = "en"): string =>
  invite.from.name?.trim().split(/\s+/)[0] || catalogueOf(language).collaborativeMenu.noName;

/** A received invite's second line: "Ana invited you · 23 songs". */
export const receivedInviteLine = (
  invite: ReceivedInvite,
  language: AppLanguage = "en",
): string => {
  const { collaboration: t, library } = catalogueOf(language);
  return t.inviteLine(inviteSender(invite, language), library.songCount(invite.songCount));
};

/** [context]'s members while it is a collaborative playlist; undefined for any other queue. */
const queueMembers = (
  context: QueueContext | null,
  membersOf: (playlistId: string) => readonly CollaborationMember[] | undefined,
): readonly CollaborationMember[] | undefined =>
  context?.kind !== "playlist" || context.id === null ? undefined : membersOf(context.id);

/**
 * Up Next keeps an adder cell before each row's X while [context] is a collaborative playlist
 * ([membersOf] gives its members, undefined for any other playlist), on every row, so the rows
 * that show no one still line up; any other queue has none.
 */
export const queueReservesAdderCell = (
  context: QueueContext | null,
  membersOf: (playlistId: string) => readonly CollaborationMember[] | undefined,
): boolean => queueMembers(context, membersOf) !== undefined;

/**
 * Up Next's adder cell: who added the entry of [itemId] (its place in the playing playlist), only
 * while [context] is a collaborative playlist ([membersOf] gives its members, undefined for any
 * other playlist). An entry without a place, of no adder, or of an account no longer a member
 * shows no one.
 */
export const queueEntryAdder = (
  context: QueueContext | null,
  itemId: number | undefined,
  {
    membersOf,
    adderOf,
  }: {
    readonly membersOf: (playlistId: string) => readonly CollaborationMember[] | undefined;
    readonly adderOf: (itemId: number) => string | null | undefined;
  },
): EntryAdder | null => {
  const members = queueMembers(context, membersOf);
  return members === undefined || itemId === undefined
    ? null
    : entryAdder(adderOf(itemId), members);
};
