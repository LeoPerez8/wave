/**
 * What a collaborative playlist's menu opens on the phone (docs/spec.md, Collaborative
 * playlists, The menu): the questions Make Collaborative, Leave Playlist, Remove and End
 * Collaboration ask, the member rows, and the plain message an action that the service
 * refused, or that couldn't reach it, shows. Which entries the
 * menu offers is `itemActions`'.
 */
import type { AlertSpec } from "./alert.ts";
import type { CollaborationMember, CollaborationResult } from "./collaborationRequests.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";

/** An alert that asks first: Cancel and its action. */
export type CollaborativeConfirmation = AlertSpec & {
  readonly action: NonNullable<AlertSpec["action"]>;
};

const text = (language: AppLanguage) => catalogueOf(language).collaborativeMenu;

/** Make Collaborative's question: what members can do, and what stays with the owner. */
export const confirmMakeCollaborative = (
  name: string,
  language: AppLanguage = "en",
): CollaborativeConfirmation => {
  const t = text(language);
  return { title: t.makeTitle(name), message: t.makeMessage, action: { label: t.makeAction } };
};

/** Make Collaborative while signed out of the Wave account: it asks to sign in first. */
export const collaborativeSignInAlert = (
  language: AppLanguage = "en",
): CollaborativeConfirmation => {
  const t = text(language);
  return { title: t.signInTitle, message: t.signInMessage, action: { label: t.signIn } };
};

/** Leave Playlist's question: it goes from the member's Library, their songs stay. */
export const confirmLeavePlaylist = (
  name: string,
  language: AppLanguage = "en",
): CollaborativeConfirmation => {
  const t = text(language);
  return {
    title: t.leaveTitle(name),
    message: t.leaveMessage,
    action: { label: t.leave, destructive: true },
  };
};

/** Remove's question for the member [name] (null: the service keeps none). */
export const confirmRemoveMember = (
  name: string | null,
  language: AppLanguage = "en",
): CollaborativeConfirmation => {
  const t = text(language);
  return {
    title: t.removeTitle(name),
    message: t.removeMessage,
    action: { label: t.remove, destructive: true },
  };
};

/** End Collaboration's question: the [otherMembers] others keep a copy. */
export const confirmEndCollaboration = (
  otherMembers: number,
  language: AppLanguage = "en",
): CollaborativeConfirmation => {
  const t = text(language);
  return {
    title: t.endTitle,
    message: t.endMessage(otherMembers),
    action: { label: t.end, destructive: true },
  };
};

/** An account as a row shows it: its photo, else its name's initial, and its name. */
export interface AccountRowFace {
  readonly accountId: string;
  /** The name's first letter, upper case; "?" without a name. */
  readonly initial: string;
  /** The Google account's photo; null where the initial shows. */
  readonly photoUrl: string | null;
  /** The Google account name, or "No name" when the service keeps none. */
  readonly name: string;
}

/** [account]'s face in a row: a member, an invited account or one the invite search found. */
export const accountRowFace = (
  account: {
    readonly accountId: string;
    readonly name: string | null;
    readonly photoUrl: string | null;
  },
  language: AppLanguage = "en",
): AccountRowFace => {
  const name = account.name?.trim() || null;
  const first = name?.[Symbol.iterator]().next().value;
  return {
    accountId: account.accountId,
    initial: first === undefined ? "?" : first.toLocaleUpperCase(),
    photoUrl: account.photoUrl,
    name: name ?? text(language).noName,
  };
};

/** One row of Members. */
export interface CollaborativeMemberRow extends AccountRowFace {
  /** Owner, You, both, or nothing. */
  readonly detail: string | null;
  /** The owner sees Remove on every other member. */
  readonly removable: boolean;
}

/**
 * Members as the list shows them, in the service's order (the owner first): a photo (else an
 * initial) and the Google account name, the member's role (including both roles for the signed-in
 * member), and Remove on the others while that account [owned] the playlist.
 */
export const collaborativeMemberRows = (
  members: readonly CollaborationMember[],
  { owned }: { readonly owned: boolean },
  language: AppLanguage = "en",
): CollaborativeMemberRow[] => {
  const t = text(language);
  return members.map((member) => ({
    ...accountRowFace(member, language),
    detail:
      member.owner && member.self
        ? t.ownerAndYou
        : member.owner
          ? t.owner
          : member.self
            ? `${t.collaborator} · ${language === "pt-BR" ? t.you.toLocaleLowerCase(language) : t.you}`
            : t.collaborator,
    removable: owned && !member.owner && !member.self,
  }));
};

/** The actions that call the service, each with a title for when it fails. */
export type CollaborativeAction =
  "make" | "sendInvite" | "cancelInvite" | "remove" | "end" | "leave" | "accept" | "decline";

/**
 * The message [action] shows when [result] isn't done: what the service refused, or that the
 * phone is offline, or that it went wrong. Null once done.
 */
export const collaborationFailure = (
  action: CollaborativeAction,
  result: CollaborationResult<unknown>,
  language: AppLanguage = "en",
): { readonly title: string; readonly message: string } | null => {
  if (result.type === "done") return null;
  const t = text(language);
  const why =
    result.type === "offline"
      ? t.why.offline
      : result.type === "refused"
        ? t.why[result.refusal]
        : t.why.failed;
  return { title: t.failed[action], message: why };
};
