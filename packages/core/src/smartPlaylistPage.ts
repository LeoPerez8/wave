/**
 * A smart playlist's page while its list isn't simply there (spec #2816, ticket #2822): worked out
 * again after the owner saved new rules, or holding songs missing from the phone. The empty
 * sentence is `madeForYouEmpty`'s, and a newer Wave's rules leave the list empty
 * (`madeForYou.ts`); this module decides what an open page shows meanwhile and its count line.
 */

import type { Catalogue } from "./catalogueEn.ts";
import { madeForYouLoading, type MadeForYouPlaylist } from "./madeForYou.ts";
import { sameStoredSmartRules, type StoredSmartRules } from "./smartRules.ts";
import { listDuration } from "./time.ts";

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
 * The count line under a smart playlist's ✦ line: "38 songs · 2 h 41 min", then "· 3 missing"
 * while some of its Library songs are missing from the phone; "Updating…" while the owner's new rules'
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
  return counted.missing === 0
    ? count
    : `${count} · ${strings.madeForYou.notHere(counted.missing)}`;
};
