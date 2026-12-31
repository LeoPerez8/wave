import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import type { NativeDownloadJob } from "@/native/waveDownloads";

import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  stubModule,
  resetTimedAnimations,
  timedAnimations,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
const core = JSON.stringify(import.meta.resolve("@wave/core"));

/** What the stubs count: the list's renders, and each song row's as "videoId: line". */
interface Counts {
  list: number;
  rows: string[];
}
const COUNTS_KEY = "__waveDownloadTickCounts";
const counts = (): Counts => {
  const scope = globalThis as unknown as Record<string, Counts | undefined>;
  return (scope[COUNTS_KEY] ??= { list: 0, rows: [] });
};

const [{ DownloadsList }, { journal }] = await loadWithStubs<
  [typeof import("./DownloadsList.tsx"), typeof import("../ytmusic/downloadJournal.ts")]
>(
  [
    import.meta.resolve("./DownloadsList.tsx"),
    import.meta.resolve("../ytmusic/downloadJournal.ts"),
  ],
  {
    ...nativeStubs(),
    "react-native-reanimated": stubModule(`
    export * from "${countingReanimated}";
    export { default } from "${countingReanimated}";
    export const useAnimatedReaction = () => {};
  `),
    "@/lib/timing": stubModule(`
    export const registerTimingBackground = () => {};
    export const timingBackgroundChanged = () => {};
  `),
    "@/localisation/localisation": stubModule(`
    import { catalogueOf } from ${core};
    const localisation = { language: "en", strings: catalogueOf("en") };
    export const useLocalisation = () => localisation;
    export const currentLocalisation = () => localisation;
  `),
    "@legendapp/list/reanimated": stubModule(`
    import { createElement, Fragment } from ${react};
    const counts = (globalThis.${COUNTS_KEY} ??= { list: 0, rows: [] });
    // Every row drawn, as Legend List draws the ones on screen: each item through renderItem.
    export const AnimatedLegendList = ({ data, keyExtractor, renderItem, ListHeaderComponent }) => {
      counts.list++;
      return createElement("view", null, ListHeaderComponent,
        data.map(item => createElement(Fragment, { key: keyExtractor(item) }, renderItem({ item }))));
    };
  `),
    "@/settings/DownloadSongRow": stubModule(`
    import { createElement } from ${react};
    const counts = (globalThis.${COUNTS_KEY} ??= { list: 0, rows: [] });
    export const DownloadSongRow = ({ song, line, children }) => {
      counts.rows.push(song.videoId + ": " + line);
      return createElement("view", null, createElement("text", null, line), children);
    };
  `),
    "@/catalog/CatalogLine": stubModule(`export const CatalogLine = () => null;`),
    "@/catalog/Hairline": stubModule(`export const Hairline = () => null;`),
    "@/components/RowReorder": stubModule(`
    export const REORDER_HANDLE_ROOM = 44;
    export const glide = () => ({});
    export const ReorderHandle = () => null;
  `),
    "@/components/TextButton": stubModule(`export const TextButton = () => null;`),
    "@/settings/DownloadRunPanel": stubModule(`
    export const DownloadRunPanel = () => null;
    export const RunBar = () => null;
  `),
    "@/settings/downloadsDrag": stubModule(`
    export const DOWNLOAD_ROW_ESTIMATE = 80;
    const drag = { drag: null, rowDrag: {}, moveSong: () => {}, moveGroup: () => {},
      liftedStyle: {}, scrollRef: { current: null }, container: { current: null }, onLayout: () => {} };
    export const useDownloadsDrag = () => drag;
    export const useDragGrip = () => "grip";
  `),
    "@/settings/SettingsPage": stubModule(`
      export const SECTION_GAP = 40;
      export const SettingsSectionHeading = () => null;
    `),
    "@/settings/FailedDownloadsSection": stubModule(`
    export const FailedDownloadRow = () => null;
    export const FailedGroupHeader = () => null;
    export const FailedSectionHeader = () => null;
  `),
    "@/settings/ytMusic": stubModule(`export const useYtMusicEnabled = () => true;`),
    "@/ytmusic/downloadRun": stubModule(`
    const run = { progress: { groups: new Map() } };
    export const useDownloadRun = () => run;
  `),
    "@/ytmusic/DownloadGroupControls": stubModule(
      `export const DownloadGroupControls = () => null;`,
    ),
    "@/ytmusic/YtDownloads": stubModule(`
    const none = [];
    export const cancelQueuedDownload = () => {};
    export const useFailedDownloads = () => none;
  `),
    "@/ytmusic/youtubeThrottle": stubModule(`export const useYoutubePauseNotice = () => null;`),
  },
);

const song = (videoId: string) => ({
  videoId,
  title: `Song ${videoId}`,
  artists: ["Artist"],
  album: null,
  durationMs: null,
  artworkUrl: null,
  explicit: false,
  albumId: null,
});
const roadTrip = { kind: "playlist" as const, id: "7", name: "Road Trip" };
const job = (
  id: string,
  phase: "transferring" | "queued",
  progress: { received?: number; total?: number } = {},
): NativeDownloadJob => ({
  id,
  song: song(id),
  phase,
  ...progress,
  origin: roadTrip,
  generation: 1,
  policy: "youtube-m4a",
});

/** The journal with "a" and "b" downloading at [a] and [b] percent and "c" and "d" waiting. */
const jobs = (a: number, b = 20): NativeDownloadJob[] => [
  job("a", "transferring", { received: a, total: 100 }),
  job("b", "transferring", { received: b, total: 100 }),
  job("c", "queued"),
  job("d", "queued"),
];

/** The journal after native's change: the ticking job fresh (its song too), the others the same objects. */
const tick = (previous: readonly NativeDownloadJob[], received: number) =>
  previous.map((job) => (job.id === "a" ? { ...job, song: { ...job.song }, received } : job));

test("a progress tick re-renders only the row whose progress changed (#1441)", async () => {
  journal.set(jobs(10));
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(DownloadsList, { header: createElement("view") }));
  });
  try {
    assert.deepEqual(counts().rows.sort(), [
      "a: Downloading · 10%",
      "b: Downloading · 20%",
      "c: Waiting to download",
      "d: Waiting to download",
    ]);
    counts().list = 0;
    counts().rows = [];
    for (const received of [11, 12, 13, 42]) {
      await act(() => journal.set(tick(journal.get(), received)));
    }
    console.log(
      `[1441] 4 progress ticks of one of 4 songs: list ${counts().list} renders, rows ${JSON.stringify(counts().rows)}`,
    );
    assert.deepEqual(
      counts().rows,
      [
        "a: Downloading · 11%",
        "a: Downloading · 12%",
        "a: Downloading · 13%",
        "a: Downloading · 42%",
      ],
      "only the ticking song's row renders, once per tick",
    );
    assert.equal(counts().list, 0, "the list itself doesn't render for a tick");

    // A song joining is a change of membership: the list renders, and the new row appears.
    counts().rows = [];
    await act(() => journal.set([...journal.get(), job("e", "queued")]));
    assert.ok(counts().list > 0);
    assert.ok(counts().rows.includes("e: Waiting to download"));
    // The songs downloading keep their rows; the waiting ones may render for their new count.
    assert.deepEqual(
      counts().rows.filter((row) => row.startsWith("a") || row.startsWith("b")),
      [],
    );
  } finally {
    await act(() => renderer?.unmount());
    journal.set([]);
  }
  assert.equal(journal.listenerCount(), 1, "only the timing background still follows the journal");
});

test("the last job closes the run header without replacing the list, even when a new run interrupts it", async () => {
  journal.set([job("a", "transferring")]);
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(createElement(DownloadsList, { header: createElement("header") }));
  });
  try {
    const header = () => tree.root.find((n) => (n.type as unknown) === "header");
    const original = header();
    const measure = (height: number) =>
      tree.root
        .find(
          (n) =>
            typeof n.type === "string" &&
            n.props.onLayout != null &&
            n.props.className !== "flex-1",
        )
        .props.onLayout({ nativeEvent: { layout: { height } } });
    resetTimedAnimations();
    measure(144);
    await act(() => journal.set([]));
    measure(0);
    assert.equal(timedAnimations(), 1);
    assert.equal(header(), original);
    await act(() => journal.set([job("b", "queued")]));
    measure(144);
    assert.equal(timedAnimations(), 2);
    assert.equal(header(), original);
  } finally {
    await act(() => tree.unmount());
    journal.set([]);
  }
});
