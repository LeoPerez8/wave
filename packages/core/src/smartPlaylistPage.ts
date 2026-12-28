/**
 * A smart playlist's page (spec #2816): what it offers around its rules (Edit Rules and its menu,
 * here and in the car), and, while its list isn't simply there (ticket #2822: worked out again
 * after the owner saved new rules, or holding songs missing from the phone), what an open page
 * shows meanwhile and its count line. The empty sentence is `madeForYouEmpty`'s, and a newer
 * Wave's rules leave the list empty (`madeForYou.ts`).
 */

import type { Catalogue } from "./catalogueEn.ts";
import {
  madeForYouLoading,
  madeForYouSummary,
  type MadeForYouId,
  type MadeForYouPlaylist,
} from "./madeForYou.ts";
import {
  isSmartRulesId,
  ownSmartRules,
  sameStoredSmartRules,
  smartRulesDescription,
  type SmartRulesId,
  type StoredSmartRules,
} from "./smartRules.ts";
import { takenOutSongs, type TakenOutList } from "./smartTakenOut.ts";
import { listDuration } from "./time.ts";

/** The page has room to explain the original rules. Cards keep their short summary. */
export const smartPlaylistReason = (
  id: MadeForYouId,
  strings: Catalogue,
  now: number,
  stored?: StoredSmartRules | null,
): string =>
  isSmartRulesId(id)
    ? (smartRulesDescription(id, stored, strings) ?? strings.madeForYou.reason[id])
    : madeForYouSummary(id, strings, now);

/** One entry of a smart playlist's menu after Play Next and Add to Queue (`smartPlaylistChoices`). */
export type SmartPlaylistMenuEntry =
  | { readonly kind: "editRules" }
  | { readonly kind: "takenOut"; readonly count: number }
  | { readonly kind: "restoreOriginal" }
  | { readonly kind: "showInPlaylists" }
  | { readonly kind: "removeFromPlaylists" };

/** What a smart playlist offers around its rules, wherever it shows (`smartPlaylistChoices`). */
export interface SmartPlaylistChoices {
  /**
   * The playlist whose rules Edit Rules opens (the ✦ line's chevron, the empty page's pill, the
   * menu's row): Forgotten favorites, Just arrived and Never played, unless a newer Wave's rules
   * hold; null where they can't be edited here.
   */
  readonly editRules: SmartRulesId | null;
  /** A newer Wave's rules hold: nothing plays, and the page and the car say to update Wave. */
  readonly newer: boolean;
  /** Its menu's entries after Play Next and Add to Queue, in order. */
  readonly menu: readonly SmartPlaylistMenuEntry[];
}

/** What [smartPlaylistChoices] reads of a smart playlist. */
export interface SmartPlaylistState {
  /** The owner's rules stored for it, or those its list was worked out by; none: the original. */
  readonly rules?: StoredSmartRules | null | undefined;
  /** Its songs taken out; none: nothing taken out. */
  readonly takenOut?: TakenOutList | undefined;
  /** Whether it shows in Playlists. */
  readonly shown?: boolean | undefined;
}

/**
 * What the smart playlist [id] offers, given [state]: whether its rules can be edited, whether a
 * newer Wave's rules hold, and its menu: Edit Rules (not with a newer Wave's rules), Removed from
 * This Playlist with its count while it names songs taken out, Restore Original while the
 * owner's rules aren't Wave's own, then Show in or Remove from Playlists. Throwbacks, New
 * releases for you and Global top have only the last.
 */
export const smartPlaylistChoices = (
  id: MadeForYouId,
  state: SmartPlaylistState,
): SmartPlaylistChoices => {
  const shown: SmartPlaylistMenuEntry = {
    kind: state.shown === true ? "removeFromPlaylists" : "showInPlaylists",
  };
  if (!isSmartRulesId(id)) return { editRules: null, newer: false, menu: [shown] };
  const own = ownSmartRules(id, state.rules);
  const newer = own?.kind === "newer";
  const count = takenOutSongs(state.takenOut ?? []).length;
  return {
    editRules: newer ? null : id,
    newer,
    menu: [
      ...(newer ? [] : [{ kind: "editRules" } as const]),
      ...(count === 0 ? [] : [{ kind: "takenOut", count } as const]),
      ...(own === null ? [] : [{ kind: "restoreOriginal" } as const]),
      shown,
    ],
  };
};

/** What an open page knows of a list: the rules it was worked out by, and whether it's ready. */
type WorkedOut = Pick<MadeForYouPlaylist<unknown, unknown>, "rules" | "status">;

/** The list an open page shows (`smartPlaylistOnPage`), and whether a newer one is on its way. */
export interface SmartPlaylistOnPage<P> {
  readonly playlist: P;
  /** The owner's rules changed and the list they give isn't ready: [playlist] is the old one. */
  readonly updating: boolean;
}

/**
 * What an open page of a smart playlist shows, given the list it opened with ([opened]), the
 * list Made for you has now ([now]) and the owner's rules in force ([inForce], null for the
 * original's): its own list while that was worked out by the rules in force, so an open page
 * doesn't change by itself; after a save, Restore Original or rules from another phone, the
 * list the rules in force give once Made for you has it ready, and until then the old one,
 * updating (no spinner, no skeleton).
 */
export const smartPlaylistOnPage = <P extends WorkedOut>(
  opened: P,
  now: P | null | undefined,
  inForce: StoredSmartRules | null,
): SmartPlaylistOnPage<P> => {
  if (sameStoredSmartRules(opened.rules ?? null, inForce)) {
    return { playlist: opened, updating: false };
  }
  if (now != null && now.status === "ready" && sameStoredSmartRules(now.rules ?? null, inForce)) {
    return { playlist: now, updating: false };
  }
  return { playlist: opened, updating: true };
};

/** What the count line counts of the list a page shows, read from its songs by the app. */
export interface SmartPlaylistCounted {
  /** Their total length. */
  readonly durationMs: number;
  /** How many are Library songs missing from the phone: greyed, a tap downloads them. */
  readonly missing: number;
}

/**
 * The count line under a smart playlist's ✦ line: "38 songs · 2 h 41 min", then, on Forgotten
 * favorites, Just arrived and Never played, "· 3 missing" while some of its Library songs are
 * missing from the phone; "Updating…" while the owner's new rules'
 * list is on its way ([updating], `smartPlaylistOnPage`) or one with the owner's rules waits for
 * its first read; a list that reads the network says it's looking (`madeForYouLoading`); null
 * for an empty list, whose page says why instead.
 */
export const smartPlaylistCountLine = (
  playlist: Pick<MadeForYouPlaylist<unknown, unknown>, "id" | "status" | "songs" | "rules">,
  updating: boolean,
  counted: SmartPlaylistCounted,
  strings: Catalogue,
): string | null => {
  if (updating) return strings.smartRules.updating;
  if (playlist.status === "loading") {
    return (
      madeForYouLoading(playlist.id, strings) ??
      (playlist.rules === undefined ? null : strings.smartRules.updating)
    );
  }
  if (playlist.songs.length === 0) return null;
  const count = `${strings.library.songCount(playlist.songs.length)} · ${
    listDuration(counted.durationMs, strings.library) ?? strings.library.minutes(1)
  }`;
  // Throwbacks, New releases for you and Global top keep phase 1's line.
  return counted.missing === 0 || !isSmartRulesId(playlist.id)
    ? count
    : `${count} · ${strings.madeForYou.notHere(counted.missing)}`;
};
