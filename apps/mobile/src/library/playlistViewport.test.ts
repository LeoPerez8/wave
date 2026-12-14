import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { PlaylistRow } from "@wave/client";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
const state = { finding: false, moves: [] as number[][] };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, viewportTest: state });
const [{ PlaylistViewportExperiment, PlaylistDetailViewport }] = await loadWithStubs<
  [typeof import("./PlaylistViewportExperiment.tsx")]
>([import.meta.resolve("./PlaylistViewportExperiment.tsx")], {
  expo: stubModule('export const requireNativeView=()=>"viewport"'),
  "react-native": stubModule("export const processColor=()=>0"),
  "@/theme/useThemeColor": stubModule('export const useThemeColor=()=>["a","b","c"]'),
  "@/native/waveAccount": stubModule("export const WaveAccount={addListener:()=>({remove(){}})}"),
  "@/sync/waveSignedIn": stubModule("export const waveAccountNow=()=>null"),
  "@/perf/perf": stubModule("export const perfMark=()=>{}"),
  "@/localisation/localisation": stubModule(
    'export const useLocalisation=()=>({strings:{settings:{more:"More"},playlists:{moveUp:"Up",moveDown:"Down",cancel:"Cancel"},itemActions:{labels:{select:"Select"}}}})',
  ),
  "@/settings/ytMusic": stubModule("export const useYtMusicEnabled=()=>false"),
  "@/settings/longPressDelay": stubModule("export const useLongPressDelayMs=()=>110"),
  "./TrackList": stubModule('export const songCount=()=>""'),
  "./FindInPlaylist": stubModule(
    'export const FindFrame="frame",FindHead="header",useFindInList=rows=>({shown:rows,found:globalThis.viewportTest.finding?[0]:null})',
  ),
  "./playlistOrder": stubModule(
    "export const moveShownPlaylist=(ids,a,b)=>globalThis.viewportTest.moves.push([...ids,a,b])",
  ),
});
test("Find suppresses reorder, rejects deleted targets and moves once in displayed order", async () => {
  let tree!: ReactTestRenderer;
  const opened: number[] = [];
  const list = (ids: number[]) =>
    createElement(PlaylistViewportExperiment, {
      header: null,
      lead: null,
      layout: "list",
      playlists: ids.map(
        (id) =>
          ({
            id,
            name: String(id),
            sort: String(id),
            createdAt: 0,
            lastEntryAddedAt: null,
            trackCount: 0,
            durationMs: 0,
            unavailableCount: 0,
            artworkPaths: [],
            hasImage: false,
            thumbPaths: ["https://example.com/private", "/local"],
          }) satisfies PlaylistRow,
      ),
      onSelect: () => {},
      onHold: () => {},
      onOpen: (p) => opened.push(p.id),
    });
  await act(async () => {
    tree = create(list([3, 2, 1]));
  });
  const view = () => tree.root.findByType("viewport" as never).props;
  assert.deepEqual(JSON.parse(view().rows).items[0].covers, ["/local"]);
  const scope = JSON.parse(view().menu).scope;
  const send = (gesture: number, action: string, id = 2, scope = JSON.parse(view().menu).scope) =>
    view().onCommand({ nativeEvent: { scope, id, gesture, action, atMs: 5 } });
  send(1, "moveUp");
  send(1, "moveUp");
  const drop = { scope, gesture: 2, id: 3, action: "move", from: 0, to: 2, targetId: 1 };
  for (const event of [
    drop,
    drop,
    { ...drop, gesture: 3, targetId: 2 },
    { ...drop, gesture: 4, from: 2 },
  ])
    view().onCommand({ nativeEvent: event });
  state.finding = true;
  await act(async () => tree.update(list([2])));
  send(2, "moveDown");
  await act(async () => tree.update(list([3])));
  send(3, "open");
  send(4, "open", 3, scope);
  send(5, "open", 3);
  assert.deepEqual(state.moves, [
    [3, 2, 1, 1, 0],
    [3, 2, 1, 0, 2],
  ]);
  assert.deepEqual(opened, [3]);
  await act(async () => tree.unmount());
});
test("two copies of a track keep separate item ids for playback and selection", async () => {
  const calls: number[] = [];
  let tree!: ReactTestRenderer;
  const items = [41, 42].map((itemId) => ({
    itemId,
    source: "library",
    track: { id: 7, title: "track", artist: "artist", thumbPath: null },
  })) as unknown as import("@wave/client").PlaylistEntryRow[];
  await act(async () => {
    tree = create(
      createElement(PlaylistDetailViewport, {
        items,
        finding: false,
        reorderable: true,
        onAction: (item) => calls.push(item.itemId),
      }),
    );
  });
  const { rows, menu, onCommand } = tree.root.findByType("viewport" as never).props;
  assert.deepEqual(
    JSON.parse(rows).items.map((r: { id: number }) => r.id),
    [41, 42],
  );
  for (const [gesture, id, action] of [
    [1, 42, "open"],
    [2, 41, "select"],
    [3, 7, "open"],
  ]) {
    onCommand({ nativeEvent: { gesture, id, action, scope: JSON.parse(menu).scope } });
  }
  assert.deepEqual(calls, [42, 41]);
  const large = Array.from({ length: 10000 }, (_, i) => ({ ...items[0]!, itemId: i }));
  await act(async () =>
    tree.update(
      createElement(PlaylistDetailViewport, {
        items: large,
        finding: false,
        reorderable: true,
        onAction: () => {},
      }),
    ),
  );
  const view = () => tree.root.findByType("viewport" as never).props;
  assert.equal(JSON.parse(view().rows).items.length, 128);
  await act(async () =>
    view().onRange({ nativeEvent: { first: 8000, scope: JSON.parse(view().menu).scope } }),
  );
  const page = JSON.parse(view().rows);
  assert.equal(page.total, 10000);
  assert.equal(page.items[8000 - page.start].id, 8000);
  assert.equal(page.items.length, 128);
  const staleScope = JSON.parse(view().menu).scope;
  const toggled: number[] = [];
  await act(async () =>
    tree.update(
      createElement(PlaylistDetailViewport, {
        items: large,
        finding: false,
        reorderable: true,
        selection: {
          selecting: true,
          isChecked: (item) => item.itemId === 8000,
          toggle: (item) => toggled.push(item.itemId),
        },
        onAction: () => assert.fail("selection must not start playback"),
      }),
    ),
  );
  const current = JSON.parse(view().menu);
  assert.equal(current.reorderable, false);
  assert.deepEqual(current.checked, [8000]);
  assert.equal(JSON.parse(view().rows).start, page.start);
  for (const [scope, gesture] of [
    [staleScope, 6],
    [current.scope, 7],
    [current.scope, 7],
  ]) {
    view().onCommand({ nativeEvent: { scope, gesture, id: 8000, action: "open" } });
  }
  assert.deepEqual(toggled, [8000]);
  await act(async () => tree.unmount());
});
