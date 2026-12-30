/**
 * Home's cold-start snapshot (#1353, docs/spec.md › Fluidity): what Home's
 * local sections last showed, saved when the app goes to the background, and
 * read before Home's first render, so a cold start draws the last Home in its
 * first frame (artwork comes from the image cache). Each section draws its
 * snapshot only until its first read this session answers, then shows the
 * read: the same rows keep their places, so nothing in sight moves. While a
 * finger is down the section keeps drawing the snapshot, and swaps when it
 * lifts, so no row moves under a tap or a scroll.
 *
 * Sections kept on the phone already (Discover's mixes, Community playlists,
 * New releases and Upcoming shows) draw their own kept copy in the first
 * frame and aren't repeated here. Nor is the Magic Queue, which opens on new
 * pages (`magicQueueSection.ts`); only its page in sight is.
 *
 * Format and bounds: Core's `storedHomeSnapshot` (version 2, at most
 * `HOME_SNAPSHOT_MAX_LENGTH`). A missing, old-format or unreadable snapshot
 * is none: Home opens as it does without one, with no error line.
 */
import {
  homeSnapshotList,
  homeSnapshotRecord,
  parseHomeSnapshot,
  storedHomeSnapshot,
  type HomeSnapshot,
  type HomeSnapshotChecks,
  type StatsListeningInput,
  type MagicQueueSeed,
} from "@wave/core";
import type { PlayableSongRow, PlaylistRow } from "@wave/client";
import type { TopAlbumsAndArtists } from "@wave/client/db/statsQueries";
import { Storage } from "expo-sqlite/kv-store";
import { useEffect, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { fingerDown } from "@/lib/backgroundWork";
import { useReadEachRender } from "@/lib/readEachRender";
import { isMadeForYouCard, type MadeForYouCard } from "@/madeForYou/madeForYouCard";
import { useKeptSame } from "@/lib/useKeptSame";
import { registerPerfMeta } from "@/perf/perf";

import type { HomeContent } from "./homeOpening";

type Seeds = readonly MagicQueueSeed<PlayableSongRow>[];

/** What the snapshot holds, by section. */
export interface HomeSnapshotSections {
  /** Recently added, Recently played, Most played and Favorites (`useHomeContent`). */
  readonly content: HomeContent;
  /** Most played albums and Most played artists. */
  readonly mostPlayed: TopAlbumsAndArtists;
  readonly orbit: Seeds;
  readonly fromYourLibrary: readonly PlaylistRow[];
  /** Made for you's cards: each playlist's id, song count and mosaic. */
  readonly madeForYou: readonly MadeForYouCard[];
  readonly stats: StatsListeningInput;
}

const KEY = "home.snapshot";

const isList = Array.isArray as (value: unknown) => value is readonly unknown[];
// not UI text: field kinds the snapshot check expects
const albums = homeSnapshotList({ id: "number" });
const seeds = homeSnapshotList<Seeds>({ source: "string", song: "object" });
const ranked = homeSnapshotList<readonly { readonly item: unknown }[]>({
  item: "object",
  countedPlays: "number",
});
const rankedWithIds = (value: unknown): boolean =>
  ranked(value) && albums(value.map((entry) => entry.item));

/** Each content list may be missing (not answered when saved), never of the wrong shape. */
const content = (value: unknown): value is HomeContent => {
  if (!homeSnapshotRecord({})(value)) return false;
  const lists = value as Readonly<Record<string, unknown>>;
  const checks: Record<string, (list: unknown) => boolean> = {
    recentlyAdded: albums,
    // not UI text: field kinds the snapshot check expects
    recentlyPlayed: homeSnapshotList({ kind: "string", context: "object", playedAt: "number" }),
    // not UI text: field kinds the snapshot check expects (a Library song or a streamed one)
    mostPlayed: homeSnapshotList({ source: "string", playCount: "number" }),
    // not UI text: field kinds the snapshot check expects (a Library song or a streamed one)
    favorites: homeSnapshotList({ source: "string" }),
  };
  return Object.entries(checks).every(
    ([name, check]) => lists[name] === undefined || check(lists[name]),
  );
};

const CHECKS: HomeSnapshotChecks<HomeSnapshotSections> = {
  content,
  mostPlayed: (value): value is TopAlbumsAndArtists =>
    homeSnapshotRecord({ albums: "object", artists: "object" })(value) &&
    rankedWithIds((value as TopAlbumsAndArtists).albums) &&
    rankedWithIds((value as TopAlbumsAndArtists).artists),
  orbit: seeds,
  fromYourLibrary: homeSnapshotList({
    id: "number",
    name: "string",
    trackCount: "number",
    thumbPaths: "object",
  }),
  madeForYou: (value): value is readonly MadeForYouCard[] =>
    isList(value) && value.every(isMadeForYouCard),
  // not UI text: field kinds the snapshot check expects
  stats: (value): value is StatsListeningInput => {
    if (
      !homeSnapshotRecord({
        period: "string",
        listenedMs: "number",
        plays: "number",
        spans: "object",
      })(value)
    )
      return false;
    const { period, spans } = value as StatsListeningInput;
    return (
      period === "week" &&
      homeSnapshotList({
        start: "number",
        end: "number",
        listenedMs: "number",
        latestPlayId: "number?",
      })(spans) &&
      spans.length === 7
    );
  },
};

/** The snapshot as read at startup; sections leave it as their reads answer. */
let cold: HomeSnapshot<HomeSnapshotSections> | null | undefined;
let coldLength = 0;

const coldStart = (): HomeSnapshot<HomeSnapshotSections> | null => {
  if (cold !== undefined) return cold;
  try {
    const stored = Storage.getItemSync(KEY);
    coldLength = stored?.length ?? 0;
    cold = parseHomeSnapshot(stored, CHECKS);
  } catch {
    // Storage that can't be read is no snapshot: Home opens as it would without one.
    cold = null;
  }
  return cold;
};

/** What each section showed last this session, saved when the app leaves. */
const live: { -readonly [K in keyof HomeSnapshotSections]?: HomeSnapshotSections[K] } = {};
let livePage: number | null = null;

/** The section [name] as the snapshot holds it, until its first read this session answers. */
export const snapshotSection = <K extends keyof HomeSnapshotSections>(
  name: K,
): HomeSnapshotSections[K] | undefined =>
  live[name] === undefined ? coldStart()?.sections[name] : undefined;

/** Estimate the draft layout from Home's existing lists without running playlist queries in the editor. */
export function usePersonalPlaylistCount() {
  return useReadEachRender(
    () => (live.fromYourLibrary ?? snapshotSection("fromYourLibrary"))?.length,
  );
}

const unheld = (): (() => void) => () => {};
const notDown = (): boolean => false;

/**
 * Home's section [name]: [value] once its read answers (noted for the next
 * snapshot), the snapshot's until then. A section drawing the snapshot keeps
 * it while a finger is down, and shows the read when the finger lifts.
 */
export const useSnapshotted = <K extends keyof HomeSnapshotSections>(
  name: K,
  value: HomeSnapshotSections[K] | undefined,
): HomeSnapshotSections[K] | undefined => {
  // Read each render: called straight here, the React Compiler would keep the snapshot's copy after
  // the section let it go, and every later touch would bring it back (#2733).
  const snapshot = useReadEachRender(() => snapshotSection(name));
  // Only a read waiting on a snapshot in sight cares where the finger is: any
  // other section would be drawn again on every touch for nothing (#1439).
  const holds = value !== undefined && snapshot !== undefined;
  const held = useSyncExternalStore(
    holds ? fingerDown.subscribe : unheld,
    holds ? fingerDown.isDown : notDown,
  );
  const shown = value === undefined || held ? snapshot : value;
  const showsRead = value !== undefined && shown === value;
  useEffect(() => {
    if (!showsRead) return;
    live[name] = value;
    // The snapshot's copy is drawn no more: let it go.
    if (cold?.sections[name] !== undefined)
      cold = { ...cold, sections: { ...cold.sections, [name]: undefined } };
  }, [name, value, showsRead]);
  // The first read mostly finds what the snapshot holds: the section has nothing to draw again.
  return useKeptSame(shown);
};

/** The carousel's page in sight at the last save, until the carousel shows one this session. */
export const snapshotCarouselPage = (): number | null => livePage ?? coldStart()?.page ?? null;

/** The carousel's page in sight, for the next snapshot. */
export const noteCarouselPage = (page: number): void => {
  livePage = page;
};

/**
 * How many of Your playlists are saved: the first five pages. All of a very large set would push
 * the whole snapshot over its bound.
 */
const SAVED_PLAYLISTS = 30;

/** Saves what Home shows now; a snapshot over its bound, or with nothing in it, is removed. */
const saveHomeSnapshot = (): void => {
  const sections = { ...coldStart()?.sections, ...live };
  const stored = storedHomeSnapshot<HomeSnapshotSections>({
    savedAt: Date.now(),
    page: snapshotCarouselPage(),
    sections: {
      ...sections,
      ...(sections.fromYourLibrary && {
        fromYourLibrary: sections.fromYourLibrary.slice(0, SAVED_PLAYLISTS),
      }),
    },
  });
  // Written off the JS thread; a failed write leaves the last snapshot, which still opens Home.
  void (stored === null ? Storage.removeItem(KEY) : Storage.setItem(KEY, stored)).catch(() => {});
};

let saving = false;

/** Saves the snapshot each time the app goes to the background, from Home's first render on. */
export const startSavingHomeSnapshot = (): void => {
  if (saving) return;
  saving = true;
  AppState.addEventListener("change", (state) => {
    if (state === "background") saveHomeSnapshot();
  });
};

registerPerfMeta("homeSnapshot", () => ({
  storedChars: coldLength,
  coldSections: Object.keys(cold?.sections ?? {}).length,
  liveSections: Object.keys(live).length,
}));
