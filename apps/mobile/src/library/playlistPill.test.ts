import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { makeExternalStore } from "@wave/client/externalStore";
import type { PlaylistPill as PlaylistPillShown } from "@wave/core";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

interface Drawn {
  readonly icon: string;
  readonly label: string;
  readonly accessibilityLabel?: string;
  readonly onPress: () => void;
}
const state = {
  playing: makeExternalStore<ReadonlySet<string>>(new Set(["7"])),
  item: makeExternalStore<number | null>(null),
  drawn: null as Drawn | null,
  renders: 0,
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, playlistPillTest: state });

const [{ PlaylistPill }] = await loadWithStubs<[typeof import("./PlaylistPill.tsx")]>(
  [import.meta.resolve("./PlaylistPill.tsx")],
  {
    ...nativeStubs(),
    "@tabler/icons-react-native/IconArrowDown": stubModule('export default "down"'),
    "@tabler/icons-react-native/IconArrowUp": stubModule('export default "up"'),
    "@/components/FloatingPill": stubModule(
      `const t = globalThis.playlistPillTest;
       export const FloatingPill = (props) => { t.renders++; t.drawn = props; return null; };`,
    ),
    "@/localisation/localisation": stubModule(
      `import { catalogueOf } from ${JSON.stringify(import.meta.resolve("@wave/core"))};
       const localisation = { strings: catalogueOf("en") };
       export const useLocalisation = () => localisation;`,
    ),
    "@/playback/hooks": stubModule(
      `import { useSyncExternalStore } from ${JSON.stringify(import.meta.resolve("react"))};
       const { playing, item } = globalThis.playlistPillTest;
       export const useCurrentPlayingIds = () => useSyncExternalStore(playing.subscribe, playing.get);
       export const useCurrentPlaylistItem = () => useSyncExternalStore(item.subscribe, item.get);`,
    ),
  },
);

type Props = Parameters<typeof PlaylistPill>[0];
const library = (itemId: number, id: number) => ({ source: "library", track: { id }, itemId });
const entries = [library(1, 5), library(2, 7), library(3, 7)] as unknown as Props["entries"];
const session = makeExternalStore({
  slots: [{}],
  loading: false,
  pendingSlots: [],
  unfilled: [],
  error: null,
});
const visit = { session } as unknown as Props["visit"];

const mounted = async (run: (page: Awaited<ReturnType<typeof open>>) => Promise<void>) => {
  const page = await open();
  try {
    await run(page);
  } finally {
    await act(() => page.tree.unmount());
    state.playing.set(new Set(["7"]));
    state.item.set(null);
  }
};
const open = async () => {
  const shown = makeExternalStore<PlaylistPillShown | null>(null);
  const places: (readonly number[])[] = [];
  const pressed: string[] = [];
  const props: Props = {
    shown,
    hidden: false,
    entries,
    playlistId: 1,
    lead: 100,
    rowHeight: 50,
    onPlaces: (tops) => places.push(tops),
    visit,
    bottom: 0,
    onSong: () => pressed.push("song"),
    onSuggestions: () => pressed.push("suggestions"),
  };
  let tree: ReactTestRenderer;
  await act(() => {
    tree = create(createElement(PlaylistPill, props));
  });
  /** What's drawn after [change]: null when no pill is. */
  const after = async (change: () => void): Promise<Drawn | null> => {
    state.drawn = null;
    await act(change);
    return state.drawn;
  };
  return {
    tree: tree!,
    places,
    pressed,
    show: (pill: PlaylistPillShown | null) => after(() => shown.set(pill)),
    update: (more: Partial<Props>) =>
      after(() => tree!.update(createElement(PlaylistPill, { ...props, ...more }))),
  };
};

test("the playing song's pill points to it, and says what it does to a screen reader", () =>
  mounted(async ({ show, pressed }) => {
    const up = await show("songUp");
    assert.equal(up?.icon, "up");
    assert.equal(up?.label, "Current Song");
    assert.equal(up?.accessibilityLabel, "Back to Current Song");
    assert.equal((await show("songDown"))?.icon, "down");
    up?.onPress();
    const suggestions = await show("suggestions");
    assert.equal(suggestions?.label, "Go to Suggestions");
    suggestions?.onPress();
    assert.deepEqual(pressed, ["song", "suggestions"]);
  }));

test("finding, selecting or dragging hides it", () =>
  mounted(async ({ show, update }) => {
    assert.ok(await show("songUp"));
    assert.equal(await update({ hidden: true }), null);
  }));

test("a song change, a move and a removal each place the song again", () =>
  mounted(async ({ places, update }) => {
    assert.deepEqual(places.at(-1), [150, 200], "both copies");
    await act(() => state.item.set(3));
    assert.deepEqual(places.at(-1), [200], "the one the queue plays");
    await update({ entries: [entries[2]!, entries[0]!, entries[1]!] });
    assert.deepEqual(places.at(-1), [100], "moved to the top");
    await update({ entries: [entries[0]!, entries[1]!] });
    assert.deepEqual(places.at(-1), [150], "removed: the copy left");
    await act(() => {
      state.item.set(null);
      state.playing.set(new Set(["9"]));
    });
    assert.deepEqual(places.at(-1), [], "a song the playlist doesn't hold");
  }));

test("rows grown by larger text move the places with them", () =>
  mounted(async ({ places, update }) => {
    await update({ rowHeight: 60 });
    assert.deepEqual(places.at(-1), [160, 220]);
  }));

test("no place is told before the head is laid out", () =>
  mounted(async ({ places, update }) => {
    await update({ lead: 0 });
    assert.deepEqual(places.at(-1), []);
  }));
