/**
 * Home's Other orbits (spec #1965): one carousel per person the owner chose,
 * from the summaries the sync service serves (`OrbitSummary`), and Edit's
 * list of the people to choose from.
 */

import { sameOrder } from "./homeSections.ts";
import { listeningLines, type KeptListening, type ListeningLine } from "./listeningNow.ts";
import { IN_YOUR_ORBIT_SONGS } from "./magicQueueCarousel.ts";
import { parseOrbitSummary, type OrbitSong, type OrbitSummary } from "./orbitSummary.ts";
import { moveItem } from "./playlists.ts";
import { recentWindowStart } from "./recentWindow.ts";
import { isRecord, readStoredRecord, readStoredTuples, storedTuples } from "./storedJson.ts";
import { videoCoverUrl } from "./streamedCover.ts";

/** Another account's summary as the sync service serves it, with who it is. */
export interface ServedOrbit {
  readonly accountId: string;
  readonly name: string;
  /** Their photo's address, or null without one. */
  readonly photo: string | null;
  readonly summary: OrbitSummary;
}

/** One person in Edit's list. */
export interface OtherOrbitsEditEntry {
  readonly accountId: string;
  /** Whether the owner chose them. */
  readonly chosen: boolean;
  /** Whether their carousel can show: served, built in the last 14 days, with 9 orbit songs. */
  readonly available: boolean;
  /** Their served summary, or null while the service serves none (made private, or gone). */
  readonly served: ServedOrbit | null;
}

/** One person's carousel, with the line under their name (Listening now, spec #2134). */
export interface OtherOrbitCarousel {
  readonly orbit: ServedOrbit;
  /** What they're listening to or listened to in the last hour, or null for no line. */
  readonly line: ListeningLine | null;
}

/** What Other orbits shows. */
export interface OtherOrbitsShown {
  /** The carousels: the listening first, then those who listened, then the rest as chosen. */
  readonly carousels: readonly OtherOrbitCarousel[];
  /** Edit's list: the chosen first, in order, then everyone else who can show, by name. */
  readonly edit: readonly OtherOrbitsEditEntry[];
  /** Whether the card inviting the owner to choose people shows. */
  readonly invitation: boolean;
}

/** What Other orbits is worked out from. */
export interface OtherOrbitsInput {
  /** The chosen account ids, in order (`settings.otherOrbits`). */
  readonly chosen: readonly string[];
  /** The summaries the service serves. */
  readonly served: readonly ServedOrbit[];
  /** This account's id, never shown. */
  readonly self: string;
  /** The phone's time. */
  readonly now: number;
  /** Listening now as last read (`GET /v1/listening`), or null with none read. */
  readonly listening?: KeptListening | null;
}

/** Where a line puts its carousel: the listening, then the listened, then the rest. */
const lineRank = (line: ListeningLine | null): number =>
  line === null ? 2 : line.kind === "listening" ? 0 : 1;

/**
 * What Other orbits shows ([input]): a carousel for each chosen person,
 * in the chosen order, whose summary is served, was built within the last 14
 * days and holds an orbit of 9 songs, never the owner's own. Edit lists the
 * chosen first, in order, those who can't show as unavailable, then everyone
 * else whose carousel could show. The invitation shows while no chosen person
 * shows and someone could. Each carousel carries its line from [input].listening at the
 * service's time: listening until the song's length has passed since its start, then listened
 * until an hour after it; those listening come first, then those who listened, the rest after
 * them, each kept in the chosen order. Nobody else's start shows.
 */
export const otherOrbitsShown = ({
  chosen,
  served,
  self,
  now,
  listening = null,
}: OtherOrbitsInput): OtherOrbitsShown => {
  const from = recentWindowStart(now);
  const shows = (orbit: ServedOrbit): boolean =>
    orbit.accountId !== self &&
    orbit.summary.at >= from &&
    orbit.summary.orbit.length >= IN_YOUR_ORBIT_SONGS;
  const byId = new Map<string, ServedOrbit>();
  for (const orbit of served) if (orbit.accountId !== self) byId.set(orbit.accountId, orbit);
  const picked = [...new Set(chosen)].filter((id) => id !== self);
  const edit: OtherOrbitsEditEntry[] = picked.map((accountId) => {
    const orbit = byId.get(accountId) ?? null;
    return { accountId, chosen: true, available: orbit !== null && shows(orbit), served: orbit };
  });
  const lines = listeningLines(listening, now);
  const carousels = edit
    .flatMap((entry) => (entry.available && entry.served !== null ? [entry.served] : []))
    .map((orbit, place) => ({ orbit, line: lines.get(orbit.accountId) ?? null, place }))
    // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh array; Hermes lacks toSorted
    .sort((a, b) => lineRank(a.line) - lineRank(b.line) || a.place - b.place)
    .map(({ orbit, line }): OtherOrbitCarousel => ({ orbit, line }));
  const others = [...byId.values()]
    .filter((orbit) => !picked.includes(orbit.accountId) && shows(orbit))
    // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh array; Hermes lacks toSorted
    .sort((a, b) => a.name.localeCompare(b.name) || (a.accountId < b.accountId ? -1 : 1));
  for (const orbit of others)
    edit.push({ accountId: orbit.accountId, chosen: false, available: true, served: orbit });
  return {
    carousels,
    edit,
    invitation: carousels.length === 0 && [...byId.values()].some(shows),
  };
};

/** The synced setting holding the chosen account ids, in the owner's order. */
export const OTHER_ORBITS_SETTING = "settings.otherOrbits";

/**
 * The chosen account ids [stored] holds (`storedOtherOrbitsChoice`), in order:
 * anything unreadable is nobody chosen, and an id is kept where it first is.
 */
export const readOtherOrbitsChoice = (stored: string | null): readonly string[] => {
  if (stored === null) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(stored);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const ids = raw.filter((id: unknown): id is string => typeof id === "string" && id !== "");
  return [...new Set(ids)];
};

/** What to store for [chosen]: nothing for nobody, so it reads back (and syncs) as the default. */
export const storedOtherOrbitsChoice = (chosen: readonly string[]): string | null =>
  chosen.length === 0 ? null : JSON.stringify(chosen);

/** Whether two choices are the same: the same people in the same order. */
export const sameOtherOrbitsChoice: (a: readonly string[], b: readonly string[]) => boolean =
  sameOrder;

/** A change made in Other orbits' Edit sheet. */
export type OtherOrbitsChoiceEdit =
  | { readonly add: string }
  | { readonly remove: string }
  | { readonly move: { readonly from: number; readonly to: number } };

/**
 * [chosen] after [edit]: a person added goes last (once), one removed leaves,
 * and one dragged goes where it was dropped.
 */
export const editOtherOrbitsChoice = (
  chosen: readonly string[],
  edit: OtherOrbitsChoiceEdit,
): readonly string[] => {
  if ("add" in edit) return chosen.includes(edit.add) ? chosen : [...chosen, edit.add];
  if ("remove" in edit) return chosen.filter((id) => id !== edit.remove);
  return moveItem(chosen, edit.move.from, edit.move.to);
};

/**
 * The served orbits as last read, kept on the phone (not synced) so Home shows
 * them at once and offline.
 */
export interface KeptOtherOrbits {
  /** When they were read (ms since the epoch). */
  readonly readAt: number;
  readonly orbits: readonly ServedOrbit[];
}

const keptOrbit = (raw: unknown): ServedOrbit | null => {
  if (!isRecord(raw)) return null;
  const { accountId, name, photo } = raw;
  if (typeof accountId !== "string" || typeof name !== "string") return null;
  if (photo !== null && typeof photo !== "string") return null;
  const summary = parseOrbitSummary(raw.summary);
  return summary === null ? null : { accountId, name, photo, summary };
};

/** What [stored] keeps (`storedKeptOtherOrbits`), or null: an unreadable orbit is left out. */
export const parseKeptOtherOrbits = (stored: string | null): KeptOtherOrbits | null => {
  const { version, readAt, orbits } = readStoredRecord(stored);
  if (version !== 1 || typeof readAt !== "number" || !Array.isArray(orbits)) return null;
  return { readAt, orbits: orbits.flatMap((raw: unknown) => keptOrbit(raw) ?? []) };
};

/** What to store for [kept]: nothing for nothing kept. */
export const storedKeptOtherOrbits = (kept: KeptOtherOrbits | null): string | null =>
  kept === null ? null : JSON.stringify({ version: 1, readAt: kept.readAt, orbits: kept.orbits });

/** The least time between two reads of the served orbits, and a failed read's wait. */
export const OTHER_ORBITS_REFRESH_MS = 10 * 60 * 1000;

/**
 * Whether Home reads the served orbits again on coming into focus: with
 * nothing kept, or 10 minutes after the last read (or a clock gone back),
 * never while a read goes on or before a failed read's [retryAt].
 */
export const otherOrbitsReadDue = (
  kept: KeptOtherOrbits | null,
  at: { readonly now: number; readonly reading: boolean; readonly retryAt: number | null },
): boolean => {
  if (at.reading) return false;
  if (at.retryAt !== null && at.now < at.retryAt) return false;
  return kept === null || kept.readAt > at.now || at.now - kept.readAt >= OTHER_ORBITS_REFRESH_MS;
};

/** The covers found for an orbit song: the owner's own, and the shared artwork lookup's. */
export interface OrbitCoverFound {
  /** The owner's cover, when the Library has the song by its recording key. */
  readonly library?: string;
  /** The shared artwork lookup's, for a song without a video. */
  readonly lookedUp?: string;
}

/**
 * An orbit song card's cover: the owner's own ([found].library), else its
 * YouTube thumbnail (which the cover view shows as its album's square cover
 * once found, else without bars: `streamedCoverShown`), else the shared
 * artwork lookup's ([found].lookedUp); none while there's none of these.
 */
export const orbitSongCover = (song: OrbitSong, found: OrbitCoverFound): string | undefined =>
  found.library ?? (song.videoId === null ? found.lookedUp : videoCoverUrl(song.videoId));

/** The covers found for orbit songs, by recording key, as kept on the phone (`readOrbitCovers`). */
export const storedOrbitCovers = (covers: ReadonlyMap<string, OrbitCoverFound>): string | null =>
  storedTuples(covers, "covers", (key, found) => [
    key,
    found.library ?? null,
    found.lookedUp ?? null,
  ]);

const coverText = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

/** The covers [stored] keeps (`storedOrbitCovers`): an entry with neither is left out. */
export const readOrbitCovers = (stored: string | null): ReadonlyMap<string, OrbitCoverFound> =>
  new Map(
    readStoredTuples(stored, "covers", ([key, library, lookedUp]) => {
      const found = { library: coverText(library), lookedUp: coverText(lookedUp) };
      if (typeof key !== "string") return null;
      if (found.library === undefined && found.lookedUp === undefined) return null;
      return [
        key,
        {
          ...(found.library === undefined ? {} : { library: found.library }),
          ...(found.lookedUp === undefined ? {} : { lookedUp: found.lookedUp }),
        },
      ] as const;
    }),
  );
