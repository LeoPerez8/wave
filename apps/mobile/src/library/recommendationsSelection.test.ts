import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactNode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { makeExternalStore } from "@wave/client/externalStore";
import type { PlaylistRecommendationState } from "@wave/core";
import type { NativeYtSong } from "../native/waveYtMusic.ts";
import type { ActionItems } from "../playback/actionTargets.ts";
import type { SongListSelection } from "../songs/useSongRows.ts";

import {
  countingReanimated,
  timedAnimations,
  resetTimedAnimations,
  iconStubs,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
const core = JSON.stringify(import.meta.resolve("@wave/core"));

interface Slot {
  readonly key: string;
  readonly track: { readonly source: "library" | "stream"; readonly id: string } & Record<
    string,
    unknown
  >;
}

/** What the stubs hold: the options the section gave its rows, and its title's action. */
interface Scope {
  rows?: { data: readonly Slot[]; selection?: SongListSelection<Slot> };
  action?: { label: string } | undefined;
}
const SCOPE_KEY = "__waveRecommendationsSelection";
const scope = (): Scope => {
  const global = globalThis as unknown as Record<string, Scope | undefined>;
  return (global[SCOPE_KEY] ??= {});
};
const shared = `(globalThis.${SCOPE_KEY} ??= {})`;

const nothing = (names: string) =>
  names
    .split(" ")
    .map((name) => `export const ${name} = () => null;`)
    .join("\n");

const streamed = (videoId: string): NativeYtSong => ({
  videoId,
  title: videoId,
  artists: ["Artist"],
  album: null,
  durationMs: 180000,
  artworkUrl: null,
  albumId: null,
  explicit: false,
});
const LIBRARY_ROW = { id: 7, title: "Local" };
const SLOTS: readonly Slot[] = [
  { key: "a", track: { ...streamed("a"), source: "stream", id: "a" } },
  { key: "lib", track: { source: "library", id: "7", title: "Local" } },
  { key: "c", track: { ...streamed("c"), source: "stream", id: "c" } },
];

const [{ PlaylistRecommendations, usePlaylistRecommendationsSelection }, selection, list] =
  await loadWithStubs<
    [
      typeof import("./PlaylistRecommendations.tsx"),
      typeof import("../selection/selection.ts"),
      typeof import("../selection/useListSelection.ts"),
    ]
  >(
    [
      import.meta.resolve("./PlaylistRecommendations.tsx"),
      import.meta.resolve("../selection/selection.ts"),
      import.meta.resolve("../selection/useListSelection.ts"),
    ],
    {
      ...nativeStubs(),
      "react-native-reanimated": stubModule(`
        export * from "${countingReanimated}";
        export { default } from "${countingReanimated}";
        export const LayoutAnimationConfig = ({ children }) => children;
      `),
      ...iconStubs({ IconArrowDown: "i", IconPlus: "i", IconX: "i" }),
      "@/localisation/localisation": stubModule(`
        import { catalogueOf } from ${core};
        const localisation = { language: "en", strings: catalogueOf("en") };
        export const useLocalisation = () => localisation;
        export const currentLocalisation = () => localisation;
      `),
      "@/catalog/grid": stubModule(`
        export const CELL = 4;
        export const grid = { row: 56, margin: 16 };
        export const twoLineRowHeight = () => 56;
      `),
      "@/catalog/Skeletons": stubModule('export const ControlledTrackRowSkeleton = "skeleton";'),
      "@/catalog/TitledSection": stubModule(`
        const scope = ${shared};
        export const TitledSection = ({ action, children }) => { scope.action = action; return children; };
      `),
      "@/components/FloatingPill": stubModule(nothing("FloatingPill")),
      "@/components/IconButton": stubModule(`
        import { createElement } from ${react};
        export const IconButton = (props) => createElement("iconbutton", props);
      `),
      "@/components/Text": stubModule('export const Text = "text";'),
      "@/components/TextButton": stubModule(nothing("TextButton")),
      "@/lib/screenSight": stubModule(`export const useScreenSight = () => null;`),
      "@/playback/actions": stubModule(nothing("playTrackIds playYtSongs")),
      "@/songs/mixedSongs": stubModule(`
        export const mixedSongEntry = () => null;
        export const openMixedSongActions = () => {};
        export const runMixedSongSwipe = () => {};
      `),
      "@/songs/useSongRows": stubModule(`
        import { createElement } from ${react};
        const scope = ${shared};
        export const useSongRows = (options) => {
          scope.rows = options;
          return { render: (item) => createElement("row", { slot: item.key }) };
        };
      `),
      "@/playback/actionTargets": stubModule(`
        export const listedTrackItem = (entry) =>
          entry.source === "library" ? { song: entry.track } : { ytSong: entry.song };
        export const tracksTarget = (items) => ({ kind: "track", items });
      `),
      "@/overlay/back": stubModule(`export const addScreenBackHandler = () => () => {};`),
      "./playlistSuggestionsVisit": stubModule(nothing("createPlaylistSuggestionsVisit")),
    },
  );

/** A store as the visit keeps them. */
const store = <T>(initial: T) => {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next: T) => {
      value = next;
      for (const listener of listeners) listener();
    },
    update: (next: (previous: T) => T) => {
      value = next(value);
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};

const session = store({
  slots: SLOTS as readonly (Slot | null)[],
  loading: false,
  pending: [] as string[],
  pendingSlots: [] as number[],
  unfilled: [] as number[],
  error: null as PlaylistRecommendationState["error"],
});
const visit = {
  session,
  libraryRows: store(new Map([["7", LIBRARY_ROW]])),
  busyLabels: store(new Map<number, string>()),
} as never;

const sectionSight = makeExternalStore<number | null>(1);
const ITEMS = [{ itemId: 1 }] as never;

/** The playlist screen's part: it keeps the section's selection, as the list may recycle it. */
const Screen = ({ shown }: { shown: boolean }): ReactNode => {
  const recommendations = usePlaylistRecommendationsSelection(visit);
  return shown
    ? createElement(PlaylistRecommendations, {
        playlistId: 1,
        items: ITEMS,
        visit,
        sectionSight,
        selection: recommendations,
      })
    : null;
};

/** What [hook] reads from the selection store, through a probe. */
const probe = async <R>(hook: () => R): Promise<R> => {
  let read: { value: R } | undefined;
  const Probe = () => {
    read = { value: hook() };
    return null;
  };
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(Probe));
  });
  await act(() => renderer!.unmount());
  return read!.value;
};
const target = (): Promise<ActionItems | null> => probe(selection.useSelectedTarget);
const buttons = (renderer: ReactTestRenderer) => renderer.root.findAllByType("iconbutton" as never);

test("a playlist's Recommendations can be selected, and the bar acts on every checked one", async () => {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(Screen, { shown: true }));
  });
  try {
    const rows = () => scope().rows!;
    const sel = () => rows().selection;
    assert.ok(sel() !== undefined, "the rows are selectable, so their menu offers Select");
    assert.equal(sel()!.selecting, false);
    assert.equal(buttons(renderer!).length, 6, "outside selection each offer has Add and Dismiss");
    assert.ok(scope().action !== undefined, "outside selection the title offers Refresh");

    // The menu's Select on the second offer.
    await act(() => sel()!.start(SLOTS[1]!));
    assert.equal(sel()!.selecting, true);
    assert.equal(sel()!.isChecked(SLOTS[1]!), true, "the held offer is checked");
    assert.equal(sel()!.isChecked(SLOTS[0]!), false);
    assert.equal(await probe(() => selection.useIsSelecting()), true, "the screen shows the bar");

    // A tap checks another, a streamed one.
    await act(() => sel()!.toggle(SLOTS[2]!));
    assert.deepEqual(
      await target(),
      { kind: "track", items: [{ song: LIBRARY_ROW }, { ytSong: SLOTS[2]!.track }] },
      "the bar acts on the Library's and YT Music's checked offers, in the section's order",
    );
    assert.equal(buttons(renderer!).length, 0, "while selecting a tap checks: no Add or Dismiss");
    assert.equal(scope().action, undefined, "no Refresh while selecting");

    // The list recycles the section away while it's out of sight: the selection stays.
    await act(() => renderer!.update(createElement(Screen, { shown: false })));
    assert.equal(await probe(() => selection.useIsSelecting()), true);
    await act(() => renderer!.update(createElement(Screen, { shown: true })));
    assert.equal(sel()!.isChecked(SLOTS[2]!), true);

    // Select All checks every offer.
    await act(() => selection.selectAllInList());
    assert.equal(((await target()) as { items: readonly unknown[] }).items.length, 3);
  } finally {
    await act(() => renderer!.unmount());
  }
  assert.equal(await probe(() => selection.useIsSelecting()), false, "leaving ends it");
});

test("selection in Recommendations doesn't mix with selection in the playlist's songs", async () => {
  let renderer: ReactTestRenderer | undefined;
  let songs: ReturnType<typeof list.useListSelection<string>> | undefined;
  const Songs = () => {
    songs = list.useListSelection({
      items: ["one", "two"],
      keyOf: (key: string) => key,
      target: () => ({ kind: "track", items: [] }),
    });
    return null;
  };
  await act(() => {
    renderer = create(
      createElement("view", null, createElement(Screen, { shown: true }), createElement(Songs)),
    );
  });
  try {
    const sel = () => scope().rows!.selection!;
    await act(() => sel().start(SLOTS[0]!));
    assert.equal(songs!.selecting, false, "the playlist's songs aren't selecting");
    assert.equal(songs!.isChecked("one"), false);

    // Selecting a playlist song leaves the Recommendations' selection.
    await act(() => songs!.start("one"));
    assert.equal(sel().selecting, false);
    assert.equal(sel().isChecked(SLOTS[0]!), false);
    assert.equal(songs!.selecting, true);
  } finally {
    await act(() => renderer!.unmount());
  }
});

test("a pending recommendation holds its place until exhausted, then closes only its gap", async () => {
  const initial = session.get();
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(createElement(Screen, { shown: true }));
  });
  try {
    const neighbour = tree.root.findByProps({ slot: "c" });
    const measure = (height: number) =>
      tree.root
        .findAll(
          (node) => typeof node.type === "string" && typeof node.props.onLayout === "function",
        )[1]!
        .props.onLayout({ nativeEvent: { layout: { height } } });
    resetTimedAnimations();
    measure(84);
    const slots = [SLOTS[0]!, null, SLOTS[2]!];
    await act(() => session.set({ ...initial, slots, pendingSlots: [1] }));
    measure(84);
    assert.equal(timedAnimations(), 0);
    await act(() =>
      session.set({
        ...initial,
        slots: [SLOTS[0]!, { ...SLOTS[1]!, key: "replacement" }, SLOTS[2]!],
      }),
    );
    measure(84);
    assert.equal(timedAnimations(), 0);
    assert.equal(tree.root.findByProps({ slot: "c" }), neighbour);
    assert.ok(tree.root.findByProps({ slot: "replacement" }));
    await act(() => session.set({ ...initial, slots }));
    measure(0);
    assert.equal(timedAnimations(), 1);
    await act(() => session.set(initial));
    measure(84);
    assert.equal(timedAnimations(), 2);
    assert.equal(tree.root.findByProps({ slot: "c" }), neighbour);
    await act(() => sectionSight.set(null));
    await act(() => session.set({ ...initial, slots }));
    measure(0);
    assert.equal(timedAnimations(), 2, "a recycled section outside the viewport stays still");
  } finally {
    await act(() => tree.unmount());
    session.set(initial);
    sectionSight.set(1);
  }
});

test("the exhausted message takes space as the final offer closes and yields to a refill", async () => {
  const initial = session.get();
  const one = { ...initial, slots: [null, null, SLOTS[2]!] };
  const empty = { ...initial, slots: [null, null, null] };
  session.set(one);
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(createElement(Screen, { shown: true }));
  });
  try {
    const frames = tree.root.findAll(
      (node) => typeof node.type === "string" && typeof node.props.onLayout === "function",
    );
    const message = "No more matching songs right now.";
    const layout = (index: number, height: number) =>
      frames[index]!.props.onLayout({ nativeEvent: { layout: { height } } });
    resetTimedAnimations();
    assert.equal(frames.length, 6, "the message has a measured place before dismissal");
    layout(2, 84);
    layout(5, 0);
    await act(() => session.set({ ...empty, pendingSlots: [2] }));
    assert.equal(tree.root.findAllByProps({ children: message }).length, 0);
    assert.equal(timedAnimations(), 0);
    await act(() => session.set(empty));
    assert.ok(frames[5]!.findByProps({ children: message }));
    layout(2, 0);
    layout(5, 48);
    assert.equal(timedAnimations(), 2);
    await act(() => session.set(one));
    assert.equal(tree.root.findAllByProps({ children: message }).length, 0);
    assert.ok(frames[2]!.findByProps({ slot: "c" }));
    layout(2, 84);
    layout(5, 0);
    assert.equal(timedAnimations(), 4);
  } finally {
    await act(() => tree.unmount());
    session.set(initial);
  }
});

test("refreshing empty suggestions animates loading, failure and retry in the same places", async () => {
  const initial = session.get();
  const empty = { ...initial, slots: [] };
  session.set(empty);
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(createElement(Screen, { shown: true }));
  });
  try {
    const frames = () =>
      tree.root.findAll(
        (node) => typeof node.type === "string" && typeof node.props.onLayout === "function",
      );
    const layout = (...heights: number[]) => {
      for (const [index, frame] of frames().entries())
        frame.props.onLayout({ nativeEvent: { layout: { height: heights[index] } } });
    };
    resetTimedAnimations();
    layout(0, 0, 0, 0, 0, 24);
    assert.equal(timedAnimations(), 0);
    const loading = { ...empty, loading: true };
    await act(() => session.set(loading));
    assert.equal(tree.root.findAllByType("skeleton" as never).length, 5);
    assert.ok(tree.root.findByProps({ accessibilityLabel: "Loading recommended songs" }));
    layout(60, 60, 60, 60, 56, 0);
    assert.equal(timedAnimations(), 6);
    await act(() => session.set({ ...empty, error: "load" }));
    assert.ok(frames().at(-1)!.findByProps({ accessibilityLiveRegion: "polite" }));
    layout(0, 0, 0, 0, 0, 48);
    assert.equal(timedAnimations(), 12);
    await act(() => session.set(loading));
    layout(60, 60, 60, 60, 56, 0);
    assert.equal(timedAnimations(), 18);
    await act(() => session.set({ ...initial, slots: SLOTS }));
    assert.ok(frames()[0]!.findByProps({ slot: "a" }));
    layout(60, 60, 56, 0, 0, 0);
    assert.equal(timedAnimations(), 21, "two unused places and the last gap close");
  } finally {
    await act(() => tree.unmount());
    session.set(initial);
  }
});
