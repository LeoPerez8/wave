import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { PlaylistRow } from "@wave/client";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
const state = {
  read: async (): Promise<{ id: number }[]> => [],
  playlists: [{ id: 7 }],
  account: "one",
  marks: [] as string[],
  /** The songs whose Song Details were read as their menus opened. */
  details: [] as unknown[],
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, playlistReferenceTest: state });
const [{ PlaylistReferenceView, NativeActionTarget, NativeSongTarget, NativeSummaryTarget }] =
  await loadWithStubs<[typeof import("./PlaylistReferenceView.tsx")]>(
    [import.meta.resolve("./PlaylistReferenceView.tsx")],
    {
      expo: stubModule('export const requireNativeView=()=>"native-menu"'),
      "react-native": stubModule(
        'export const View="view",processColor=()=>123,StyleSheet={absoluteFill:{}}',
      ),
      "@/localisation/localisation": stubModule(
        'export const useLocalisation=()=>({language:"en",strings:{}})',
      ),
      "@/library/findLyricsAndGenre": stubModule("export const readMenuSound=async()=>false"),
      "@/library/dislikes": stubModule("export const useDislikedSongs=()=>new Set()"),
      "@/library/routes": stubModule("export const useCurrentPath=()=>'/songs'"),
      "@/settings/lyricsAndGenre": stubModule(
        "export const useLyricsAndGenreLookupsEnabled=()=>true",
      ),
      "@/settings/ytMusic": stubModule("export const useYtMusicEnabled=()=>true"),
      "@/ytmusic/YtDownloads": stubModule("export const useMissingSongDownloadStatus=()=>null"),
      "@/library/sectionSongs": stubModule(
        "export const songsWithIds=()=>globalThis.playlistReferenceTest.read()",
      ),
      "@/library/songDetailsAhead": stubModule(
        "export const prepareSongDetails=song=>globalThis.playlistReferenceTest.details.push(song)",
      ),
      "@/library/playlists": stubModule(
        "export const currentPlaylists=async()=>globalThis.playlistReferenceTest.playlists, knownPlaylists=()=>globalThis.playlistReferenceTest.playlists",
      ),
      "@/native/waveAccount": stubModule(
        "export const WaveAccount={addListener:()=>({remove(){}})}",
      ),
      "@/perf/perf": stubModule(
        "export const perfMark=(name,detail)=>globalThis.playlistReferenceTest.marks.push(name+detail)",
      ),
      "@/playback/playTarget": stubModule(
        "export const playTarget=(_,shuffle)=>globalThis.playlistReferenceTest.marks.push(shuffle?'shuffle':'play')",
      ),
      "@/playback/itemActions": stubModule(
        'export const songMenuActions=(_,opts)=>[{action:"select",onPress:opts.onSelect}], useItemActions=(_,opts)=>[{action:"select",label:"Selecionar",onPress:opts.onSelect},{action:"fixSongs",waiting:true},{action:"deletePlaylist",label:"Excluir",destructive:true,onPress:()=>{}}]',
      ),
      "@/settings/longPressDelay": stubModule("export const useLongPressDelayMs=()=>110"),
      "@/sync/waveSignedIn": stubModule(
        "export const waveAccountNow=()=>globalThis.playlistReferenceTest.account",
      ),
      "@/theme/useThemeColor": stubModule('export const useThemeColor=()=>["white","black"]'),
    },
  );
test("real row binding dispatches Select once, drops stale commands and records no title", async () => {
  let count = 0;
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      createElement(PlaylistReferenceView, {
        playlist: { id: 7, name: "private" } as PlaylistRow,
        detail: "1",
        onOpen: () => assert.fail(),
        onSelect: () => {
          count++;
        },
      }),
    );
  });
  const props = tree.root.findByType("native-menu" as never).props;
  const { key, plan, delay } = JSON.parse(props.descriptor);
  // The whole plan, with no More or Cancel stub: Play and Shuffle, then Core's entries.
  assert.deepEqual(plan.rows, [
    { action: "play", label: "Play", destructive: false, enabled: true },
    { action: "shuffle", label: "Shuffle", destructive: false, enabled: true },
    { action: "select", label: "Selecionar", destructive: false, enabled: true },
    { action: "fixSongs", label: "Fix Songs", destructive: false, enabled: false },
    { action: "deletePlaylist", label: "Excluir", destructive: true, enabled: true },
  ]);
  assert.equal(key, plan.item + "/" + plan.revision);
  assert.equal(delay, 110);
  const command = (gesture: number, item = plan.item, action = "select") =>
    props.onCommand({
      nativeEvent: { binding: key, item, revision: plan.revision, gesture, action, atMs: 135 },
    });
  command(1, "old");
  command(1, plan.item, "fixSongs");
  command(1);
  command(1);
  state.playlists = [];
  command(2);
  state.playlists = [{ id: 7 }];
  state.account = "two";
  command(3);
  assert.equal(count, 1);
  props.onTiming({
    nativeEvent: { binding: key, inputMs: 110, readyMs: 120, drawMs: 130, gesture: 1 },
  });
  assert.doesNotMatch(state.marks.join(" "), /private/);
  assert.ok(state.marks.some((mark) => mark.includes("longPressMenu")));
  state.account = "one";
  await command(5, plan.item, "shuffle");
  assert.ok(state.marks.includes("shuffle"));
  await act(async () => tree.unmount());
});
/** Where a native menu command says it was drawn from: the descriptor's plan. */
const drawn = (props: { [name: string]: unknown }) => {
  const { key, plan } = JSON.parse(String(props.descriptor));
  return { binding: key, item: plan.item, revision: plan.revision };
};

test("a recycled song cannot accept a late action after A to B to A or unmount", async () => {
  const calls: string[] = [];
  let tree!: ReactTestRenderer;
  const card = (identity: string) =>
    createElement(NativeActionTarget, {
      identity,
      title: "same",
      description: "same",
      onOpen: () => {},
      entries: [
        {
          action: "select",
          label: "Select",
          onPress: () => {
            calls.push(identity);
          },
        },
      ],
    });
  await act(async () => {
    tree = create(card("A"));
  });
  const current = () => tree.root.findByType("native-menu" as never).props;
  const first = current();
  const command = { nativeEvent: { ...drawn(first), gesture: 1, action: "select", atMs: 30 } };
  await act(async () => tree.update(card("B")));
  await act(async () => tree.update(card("A")));
  first.onCommand(command);
  current().onCommand(command);
  const latest = current();
  Object.assign(command.nativeEvent, drawn(latest));
  latest.onCommand(command);
  await act(async () => tree.unmount());
  latest.onCommand({ nativeEvent: { ...command.nativeEvent, gesture: 2 } });
  assert.deepEqual(calls, ["A"]);
});

test("restoring a removed action does not revive the previous binding", async () => {
  let count = 0;
  let tree!: ReactTestRenderer;
  const card = (waiting: boolean) =>
    createElement(NativeActionTarget, {
      identity: "a",
      title: "A",
      description: "A",
      onOpen() {},
      entries: [
        {
          action: "favorite",
          label: "Favorite",
          waiting,
          onPress() {
            count++;
          },
        },
      ],
    });
  await act(async () => {
    tree = create(card(false));
  });
  const current = () => tree.root.findByType("native-menu" as never).props;
  const { key: binding, plan } = JSON.parse(current().descriptor);
  await act(async () => tree.update(card(true)));
  assert.equal(JSON.parse(current().descriptor).plan.rows[0].enabled, false);
  await act(async () => tree.update(card(false)));
  assert.equal(JSON.parse(current().descriptor).plan.revision, plan.revision + 2);
  current().onCommand({
    nativeEvent: {
      binding,
      item: plan.item,
      revision: plan.revision,
      gesture: 3,
      action: "favorite",
    },
  });
  assert.equal(count, 0);
  await act(async () => tree.unmount());
});

test("a song action waits for the live row and drops deleted and superseded replies", async () => {
  const calls: number[] = [];
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      createElement(NativeSongTarget, {
        song: { id: 7, title: "A" } as import("@wave/client").SongRow,
        description: "A",
        onOpen() {},
        onSelect() {
          calls.push(7);
        },
      }),
    );
  });
  const props = tree.root.findByType("native-menu" as never).props;
  const { key: binding, plan } = JSON.parse(props.descriptor);
  const select = (gesture: number) =>
    props.onCommand({
      nativeEvent: { binding, item: plan.item, revision: plan.revision, gesture, action: "select" },
    });
  await select(1);
  assert.deepEqual(calls, []);
  const pending = Promise.withResolvers<{ id: number }[]>();
  state.read = () => pending.promise;
  const old = select(2);
  state.read = async () => [{ id: 7 }];
  await select(3);
  await select(3);
  pending.resolve([{ id: 7 }]);
  await old;
  assert.deepEqual(calls, [7]);
  await act(async () => tree.unmount());
});

test("paged songs publish Core actions before a read and a newly opened menu supersedes the read", async () => {
  const pending = Promise.withResolvers<{ id: number }[]>();
  state.read = () => pending.promise;
  let selected = false;
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      createElement(NativeSummaryTarget, {
        songId: 9,
        title: "A",
        description: "A",
        starred: false,
        facts: { albumId: 1, artistIds: [2] },
        onOpen() {},
        onSelect() {
          selected = true;
        },
      }),
    );
  });
  const props = tree.root.findByType("native-menu" as never).props;
  const { key: binding, plan, id } = JSON.parse(props.descriptor);
  assert.equal(id, 9);
  // Core's whole song plan, labelled from its catalogue, published before any hold.
  const rows = new Map<string, { label: string; destructive: boolean }>(
    plan.rows.map((row: { action: string; label: string; destructive: boolean }) => [
      row.action,
      row,
    ]),
  );
  assert.equal(rows.get("playNext")?.label, "Play Next");
  assert.equal(rows.get("favorite")?.label, "Favorite");
  assert.ok(rows.has("select"));
  assert.equal(rows.get("delete")?.destructive, true);
  assert.ok(!rows.has("more") && !rows.has("cancel"));
  const reply = props.onCommand({
    nativeEvent: {
      binding,
      item: plan.item,
      revision: plan.revision,
      gesture: 10,
      action: "select",
    },
  });
  props.onTiming({ nativeEvent: { binding, gesture: 11, phase: "open", atMs: 50 } });
  pending.resolve([{ id: 9 }]);
  await reply;
  assert.equal(selected, false);
  assert.deepEqual(state.details, [{ trackId: 9 }]);
  await act(async () => tree.unmount());
});
