/**
 * The sync service's routes for collaborative playlists (`apps/sync/README.md`, Collaborative
 * playlists, Invites, `PUT /v1/account/name`), as the app calls them. The session token
 * stays with the phone's native module and the desktop's main process, which send each request
 * only when `isCollaborationRequest` takes it; this builds the requests and reads the answers.
 * An answer is what the route gives, a refusal the caller can act on, or a failure.
 */
import { accountPhotoUrl } from "./accountPhoto.ts";
import type { InviteAccount, PendingInvite } from "./collaborationScreen.ts";
import {
  readPlaylistEntry,
  readPullPage,
  readPushAnswer,
  type SyncPlaylistEntry,
  type SyncPullPage,
  type SyncPushAnswer,
} from "./syncWire.ts";

export type CollaborationMethod = "GET" | "POST" | "PUT" | "DELETE";

export interface CollaborationRequest {
  readonly method: CollaborationMethod;
  /** The route and its query, as the service takes it. */
  readonly path: string;
  /** JSON, or null for none. */
  readonly body: string | null;
}

/** One member of a collaborative playlist, as the service lists them. */
export interface CollaborationMember {
  /** The service's id of the account: the one Remove takes, and an entry's `addedBy`. */
  readonly accountId: string;
  /** The Google account name; null when the service has none. */
  readonly name: string | null;
  /**
   * The Google account's photo, an address `accountPhotoUrl` accepts; null when the service has
   * none, or sent none (one from before photos were kept, or a member stored before them).
   */
  readonly photoUrl: string | null;
  readonly joinedAt: number;
  readonly owner: boolean;
  /** The account that asked. */
  readonly self: boolean;
}

/** A playlist's collaboration: the owner first, then the others in the order they joined. */
export interface Collaboration {
  readonly playlistId: string;
  readonly members: readonly CollaborationMember[];
}

/** The invite link the owner just created. Only this answer ever holds the link. */
export interface CreatedInvite {
  readonly url: string;
  readonly expiresAt: number;
}

/** The playlist's active link, without its address: when it was made and its last day. */
export interface ActiveInvite {
  readonly createdAt: number;
  readonly expiresAt: number;
}

/** What an invite link names, before anyone joins. */
export interface InviteDetails {
  readonly playlistId: string;
  readonly playlistName: string | null;
  readonly ownerName: string | null;
}

/** An invite a playlist sent, as its members list them: who, by whom and when. */
export interface SentInvite extends PendingInvite {
  readonly createdAt: number;
}

/** An invite the session's account received, with what the playlist holds now. */
export interface PlaylistInvite {
  readonly playlistId: string;
  /** Null for a playlist the service holds no name for. */
  readonly playlistName: string | null;
  /** Its songs now, removed ones aside. */
  readonly songCount: number;
  /** The member who sent it. */
  readonly from: InviteAccount;
  readonly createdAt: number;
  /** Its members, the owner first. */
  readonly members: readonly CollaborationMember[];
  /** Its entries, as a member's pull gives them, in their order. */
  readonly entries: readonly SyncPlaylistEntry[];
}

/**
 * Why the service refused a call, each one something the app tells or acts on:
 * - `notMember`: the playlist isn't collaborative (or ended), or the account isn't in it.
 * - `notOwner`: only the owner may do that.
 * - `ownerCannotLeave`: the owner leaving, or removing itself.
 * - `deleted`: the owner deleted the playlist.
 * - `notFound`: the playlist (or the member to remove) isn't there.
 * - `taken`: the playlist id names another account's collaboration.
 * - `linkNotValid`: the invite link names nothing, expired, was turned off or replaced.
 * - `alreadyMember`: the account invited is in the playlist already.
 * - `alreadyInvited`: the account invited has an invite to it already.
 * - `notInviter`: only the member who sent an invite, or the owner, cancels it.
 * - `noInvite`: the invite is gone: answered, cancelled, or its playlist ended.
 * - `full`: a limit of the service; `limit` names which.
 */
export type CollaborationRefusal =
  | "notMember"
  | "notOwner"
  | "ownerCannotLeave"
  | "deleted"
  | "notFound"
  | "taken"
  | "linkNotValid"
  | "alreadyMember"
  | "alreadyInvited"
  | "notInviter"
  | "noInvite"
  | "full";

/**
 * What a call came to. `refused` is the service saying no, `failed` an answer that isn't one
 * (a server error, a rate limit, an answer of the wrong shape, or nothing sent), and `offline`
 * the device having no connection: nothing reached the service.
 */
export type CollaborationResult<T> =
  | { readonly type: "done"; readonly value: T }
  | { readonly type: "refused"; readonly refusal: CollaborationRefusal; readonly limit?: string }
  | { readonly type: "failed"; readonly status: number | null }
  | { readonly type: "offline" };

/** A request and how to read its 2xx answer (null: not the route's shape). */
export interface CollaborationCall<T> {
  readonly request: CollaborationRequest;
  readonly read: (body: string) => { readonly value: T } | null;
  /** The route takes an invite token: its `not_found` means the link, not a playlist. */
  readonly invite?: boolean;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const parse = (body: string): unknown => {
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return undefined;
  }
};

const textOrNull = (value: unknown): value is string | null =>
  value === null || typeof value === "string";

/**
 * Reads one member as the service lists it, or as a device kept it: a member without a photo
 * (from a service, or a record, from before photos were kept) has none. Null when [raw] isn't
 * a member's shape.
 */
export const readCollaborationMember = (raw: unknown): CollaborationMember | null =>
  isRecord(raw) &&
  typeof raw.accountId === "string" &&
  textOrNull(raw.name) &&
  Number.isSafeInteger(raw.joinedAt) &&
  typeof raw.owner === "boolean" &&
  typeof raw.self === "boolean"
    ? {
        accountId: raw.accountId,
        name: raw.name,
        photoUrl: accountPhotoUrl(raw.photoUrl),
        joinedAt: raw.joinedAt as number,
        owner: raw.owner,
        self: raw.self,
      }
    : null;

/**
 * Reads a `Collaboration` (the answer of make, members and join, and each of a pull's
 * `collaborations`). A member that isn't one's shape is left out; null without a playlist id
 * or member list.
 */
export const readCollaboration = (raw: unknown): Collaboration | null => {
  if (!isRecord(raw) || typeof raw.playlistId !== "string" || !Array.isArray(raw.members))
    return null;
  return {
    playlistId: raw.playlistId,
    members: raw.members.flatMap((member: unknown) => readCollaborationMember(member) ?? []),
  };
};

const nothing = (): { readonly value: null } => ({ value: null });

/** Wraps a reader that answers null for a body that isn't its shape. */
const some =
  <T>(read: (body: string) => T | null) =>
  (body: string): { readonly value: T } | null => {
    const value = read(body);
    return value === null ? null : { value };
  };

const query = (route: string, params: readonly (readonly [string, string])[]): string =>
  `${route}?${params.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&")}`;

const call = <T>(
  method: CollaborationMethod,
  path: string,
  body: unknown,
  read: (body: string) => { readonly value: T } | null,
  invite = false,
): CollaborationCall<T> => ({
  request: { method, path, body: body === undefined ? null : JSON.stringify(body) },
  read,
  ...(invite ? { invite } : {}),
});

const collaborationOf = some((body) => readCollaboration(parse(body)));

/** What an app sends of its Google account: its name, its photo, or both. */
export interface AccountFields {
  readonly name?: string;
  readonly photoUrl?: string;
}

/**
 * `PUT /v1/account/name`: keeps the Google account name and photo [fields] gives for the
 * session's account, in one request; a field left out isn't sent.
 */
export const accountCall = ({ name, photoUrl }: AccountFields): CollaborationCall<null> =>
  call(
    "PUT",
    "/v1/account/name",
    { ...(name === undefined ? {} : { name }), ...(photoUrl === undefined ? {} : { photoUrl }) },
    nothing,
  );

/** `POST /v1/collaboration`: makes a playlist of the account collaborative, owned by it. */
export const makeCollaborationCall = (playlistId: string): CollaborationCall<Collaboration> =>
  call("POST", "/v1/collaboration", { playlistId }, collaborationOf);

/** `DELETE /v1/collaboration`: the owner ends it; the playlist's rows stay. */
export const endCollaborationCall = (playlistId: string): CollaborationCall<null> =>
  call("DELETE", query("/v1/collaboration", [["playlist", playlistId]]), undefined, nothing);

/** `GET /v1/collaboration/members`: the playlist's members, for any of them. */
export const membersCall = (playlistId: string): CollaborationCall<Collaboration> =>
  call(
    "GET",
    query("/v1/collaboration/members", [["playlist", playlistId]]),
    undefined,
    collaborationOf,
  );

/** `DELETE /v1/collaboration/members`: the owner removes the member [accountId]. */
export const removeMemberCall = (playlistId: string, accountId: string): CollaborationCall<null> =>
  call(
    "DELETE",
    query("/v1/collaboration/members", [
      ["playlist", playlistId],
      ["account", accountId],
    ]),
    undefined,
    nothing,
  );

/** `DELETE /v1/collaboration/membership`: a member who isn't the owner leaves. */
export const leaveCollaborationCall = (playlistId: string): CollaborationCall<null> =>
  call(
    "DELETE",
    query("/v1/collaboration/membership", [["playlist", playlistId]]),
    undefined,
    nothing,
  );

/**
 * `POST /v1/collaboration/invite`: the owner creates a link, ending the active one.
 * Gone from the service and refused by `isCollaborationRequest`: invites replaced links
 * (#1974), and #1979 removes this call with the app's link screens.
 */
export const createInviteCall = (playlistId: string): CollaborationCall<CreatedInvite> =>
  call(
    "POST",
    "/v1/collaboration/invite",
    { playlistId },
    some((body) => {
      const raw = parse(body);
      return isRecord(raw) && typeof raw.url === "string" && Number.isSafeInteger(raw.expiresAt)
        ? { url: raw.url, expiresAt: raw.expiresAt as number }
        : null;
    }),
  );

/**
 * `GET /v1/collaboration/invite`: the active link's dates, null when none lets people in.
 * Gone from the service and refused by `isCollaborationRequest`: invites replaced links
 * (#1974), and #1979 removes this call with the app's link screens.
 */
export const readInviteCall = (playlistId: string): CollaborationCall<ActiveInvite | null> =>
  call("GET", query("/v1/collaboration/invite", [["playlist", playlistId]]), undefined, (body) => {
    const raw = parse(body);
    if (!isRecord(raw)) return null;
    const invite = raw.invite;
    if (invite === null) return { value: null };
    return isRecord(invite) &&
      Number.isSafeInteger(invite.createdAt) &&
      Number.isSafeInteger(invite.expiresAt)
      ? { value: { createdAt: invite.createdAt as number, expiresAt: invite.expiresAt as number } }
      : null;
  });

/**
 * `DELETE /v1/collaboration/invite`: the owner turns the active link off.
 * Gone from the service and refused by `isCollaborationRequest`: invites replaced links
 * (#1974), and #1979 removes this call with the app's link screens.
 */
export const turnOffInviteCall = (playlistId: string): CollaborationCall<null> =>
  call("DELETE", query("/v1/collaboration/invite", [["playlist", playlistId]]), undefined, nothing);

/**
 * `POST /v1/invite`: what the link's [token] names. Joins nothing.
 * Gone from the service and refused by `isCollaborationRequest`: invites replaced links
 * (#1974), and #1979 removes this call with the app's link screens.
 */
export const lookUpInviteCall = (token: string): CollaborationCall<InviteDetails> =>
  call(
    "POST",
    "/v1/invite",
    { token },
    some((body) => {
      const raw = parse(body);
      return isRecord(raw) &&
        typeof raw.playlistId === "string" &&
        textOrNull(raw.playlistName) &&
        textOrNull(raw.ownerName)
        ? { playlistId: raw.playlistId, playlistName: raw.playlistName, ownerName: raw.ownerName }
        : null;
    }),
    true,
  );

/**
 * `POST /v1/invite/join`: makes the session's account a member with the link's [token].
 * Gone from the service and refused by `isCollaborationRequest`: invites replaced links
 * (#1974), and #1979 removes this call with the app's link screens.
 */
export const joinInviteCall = (token: string): CollaborationCall<Collaboration> =>
  call("POST", "/v1/invite/join", { token }, collaborationOf, true);

const accountOf = (raw: unknown): InviteAccount | null =>
  isRecord(raw) && typeof raw.accountId === "string" && textOrNull(raw.name)
    ? { accountId: raw.accountId, name: raw.name, photoUrl: accountPhotoUrl(raw.photoUrl) }
    : null;

/** Reads the list [key] of an answer, each item by [read]; an item it can't read is left out. */
const listOf =
  <T>(key: string, read: (raw: unknown) => T | null) =>
  (body: string): { readonly value: T[] } | null => {
    const raw = parse(body);
    const items = isRecord(raw) ? raw[key] : undefined;
    return Array.isArray(items)
      ? { value: items.flatMap((item: unknown) => read(item) ?? []) }
      : null;
  };

/** `GET /v1/accounts/search`: other Wave accounts whose name holds [text]; never an email. */
export const searchAccountsCall = (text: string): CollaborationCall<InviteAccount[]> =>
  call(
    "GET",
    query("/v1/accounts/search", [["q", text]]),
    undefined,
    listOf("accounts", accountOf),
  );

/** `POST /v1/collaboration/invites`: a member invites the account [accountId]. */
export const sendInviteCall = (playlistId: string, accountId: string): CollaborationCall<null> =>
  call("POST", "/v1/collaboration/invites", { playlistId, accountId }, nothing);

/** `DELETE /v1/collaboration/invites`: the member who sent it, or the owner, cancels it. */
export const cancelInviteCall = (playlistId: string, accountId: string): CollaborationCall<null> =>
  call(
    "DELETE",
    query("/v1/collaboration/invites", [
      ["playlist", playlistId],
      ["account", accountId],
    ]),
    undefined,
    nothing,
  );

/** `GET /v1/collaboration/invites`: the playlist's invites not answered yet, for its members. */
export const sentInvitesCall = (playlistId: string): CollaborationCall<SentInvite[]> =>
  call(
    "GET",
    query("/v1/collaboration/invites", [["playlist", playlistId]]),
    undefined,
    listOf("invites", (raw) => {
      const account = accountOf(raw);
      return account !== null &&
        isRecord(raw) &&
        typeof raw.invitedBy === "string" &&
        Number.isSafeInteger(raw.createdAt)
        ? { ...account, invitedBy: raw.invitedBy, createdAt: raw.createdAt as number }
        : null;
    }),
  );

/** `GET /v1/invites`: the session's account's invites, newest first, each with a preview. */
export const receivedInvitesCall = (): CollaborationCall<PlaylistInvite[]> =>
  call(
    "GET",
    "/v1/invites",
    undefined,
    listOf("invites", (raw) => {
      if (!isRecord(raw)) return null;
      const from = accountOf(raw.from);
      return typeof raw.playlistId === "string" &&
        textOrNull(raw.playlistName) &&
        Number.isSafeInteger(raw.songCount) &&
        from !== null &&
        Number.isSafeInteger(raw.createdAt) &&
        Array.isArray(raw.members) &&
        Array.isArray(raw.entries)
        ? {
            playlistId: raw.playlistId,
            playlistName: raw.playlistName,
            songCount: raw.songCount as number,
            from,
            createdAt: raw.createdAt as number,
            members: raw.members.flatMap(
              (member: unknown) => readCollaborationMember(member) ?? [],
            ),
            entries: raw.entries.flatMap((entry: unknown) => readPlaylistEntry(entry) ?? []),
          }
        : null;
    }),
  );

/** `POST /v1/invites/accept`: joins the playlist of the session's account's invite. */
export const acceptInviteCall = (playlistId: string): CollaborationCall<Collaboration> =>
  call("POST", "/v1/invites/accept", { playlistId }, collaborationOf);

/** `POST /v1/invites/decline`: declines the session's account's invite; no one is told. */
export const declineInviteCall = (playlistId: string): CollaborationCall<null> =>
  call("POST", "/v1/invites/decline", { playlistId }, nothing);

/**
 * `POST /v1/collaboration/push`: a member's push of one playlist's row and entries ([body],
 * as `pushBody` writes it for those tables only).
 */
export const playlistPushCall = (
  playlistId: string,
  body: string,
): CollaborationCall<SyncPushAnswer> => ({
  request: {
    method: "POST",
    path: query("/v1/collaboration/push", [["playlist", playlistId]]),
    body,
  },
  // A service from before change-time corrections answers no `corrected`: still a push done.
  read: (answer) => ({ value: readPushAnswer(answer) }),
});

/** `GET /v1/collaboration/pull`: the playlist's changes after [since] (null: from the start). */
export const playlistPullCall = (
  playlistId: string,
  since: string | null,
): CollaborationCall<SyncPullPage> =>
  call(
    "GET",
    query("/v1/collaboration/pull", [
      ["playlist", playlistId],
      ...(since === null ? [] : [["since", since] as const]),
    ]),
    undefined,
    some(readPullPage),
  );

/** An id or cursor as the routes take it in a query. */
const ID = "[0-9A-Za-z_-]{1,128}";

/** A search text as `encodeURIComponent` writes it, up to the service's 200 characters. */
const SEARCH_TEXT = "[0-9A-Za-z%_.!~*'()-]{0,1800}";

/** Every request the app may send for collaborative playlists, by method. */
const ALLOWED: readonly (readonly [CollaborationMethod, RegExp])[] = [
  ["PUT", /^\/v1\/account\/name$/],
  ["POST", /^\/v1\/collaboration$/],
  ["DELETE", new RegExp(`^/v1/collaboration\\?playlist=${ID}$`)],
  ["GET", new RegExp(`^/v1/collaboration/members\\?playlist=${ID}$`)],
  ["DELETE", new RegExp(`^/v1/collaboration/members\\?playlist=${ID}&account=${ID}$`)],
  ["DELETE", new RegExp(`^/v1/collaboration/membership\\?playlist=${ID}$`)],
  ["GET", new RegExp(`^/v1/accounts/search\\?q=${SEARCH_TEXT}$`)],
  ["POST", /^\/v1\/collaboration\/invites$/],
  ["DELETE", new RegExp(`^/v1/collaboration/invites\\?playlist=${ID}&account=${ID}$`)],
  ["GET", new RegExp(`^/v1/collaboration/invites\\?playlist=${ID}$`)],
  ["GET", /^\/v1\/invites$/],
  ["POST", /^\/v1\/invites\/accept$/],
  ["POST", /^\/v1\/invites\/decline$/],
  ["POST", new RegExp(`^/v1/collaboration/push\\?playlist=${ID}$`)],
  ["GET", new RegExp(`^/v1/collaboration/pull\\?playlist=${ID}(&since=${ID})?$`)],
];

/**
 * Whether [method] [path] is one of the collaboration requests the app may send with the
 * session: the phone's native module (`WaveAccountClient.kt`, the same patterns) and the
 * desktop's main process check it before sending.
 */
export const isCollaborationRequest = (method: string, path: string): boolean =>
  ALLOWED.some(([allowed, pattern]) => allowed === method && pattern.test(path));

const REFUSALS: Readonly<Record<string, CollaborationRefusal>> = {
  not_member: "notMember",
  not_owner: "notOwner",
  owner_cannot_leave: "ownerCannotLeave",
  deleted: "deleted",
  not_found: "notFound",
  taken: "taken",
  invite_ended: "linkNotValid",
  already_member: "alreadyMember",
  already_invited: "alreadyInvited",
  not_inviter: "notInviter",
  no_invite: "noInvite",
};

/** What [call] came to, from the service's [status] and [body]. */
export const collaborationAnswer = <T>(
  call: CollaborationCall<T>,
  status: number,
  body: string,
): CollaborationResult<T> => {
  if (status >= 200 && status <= 299) {
    const read = call.read(body);
    return read === null ? { type: "failed", status } : { type: "done", value: read.value };
  }
  const answer = parse(body);
  const error = isRecord(answer) ? answer.error : undefined;
  if (error === "limit" && (status === 403 || status === 413)) {
    const limit = isRecord(answer) && typeof answer.limit === "string" ? answer.limit : undefined;
    return { type: "refused", refusal: "full", ...(limit === undefined ? {} : { limit }) };
  }
  const refusal = typeof error === "string" ? REFUSALS[error] : undefined;
  if (refusal === undefined || !REFUSAL_STATUS[refusal].includes(status))
    return { type: "failed", status };
  return {
    type: "refused",
    refusal: call.invite === true && refusal === "notFound" ? "linkNotValid" : refusal,
  };
};

/** The status each refusal comes with; the same error with another status is a failure. */
const REFUSAL_STATUS: Readonly<Record<CollaborationRefusal, readonly number[]>> = {
  notMember: [403],
  notOwner: [403],
  ownerCannotLeave: [403],
  deleted: [403],
  notFound: [404],
  taken: [409],
  linkNotValid: [410],
  alreadyMember: [409],
  alreadyInvited: [409],
  notInviter: [403],
  noInvite: [404],
  full: [403, 413],
};
