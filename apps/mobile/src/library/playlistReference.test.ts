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
        'export const useLocalisation=()=>({strings:{itemActions:{labels:new Proxy({},{get:(_,key)=>key})},settings:{more:"Mais"},playlists:{cancel:"Cancelar"}}})',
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
      "@/library/playlists": stubModule(
        "export const currentPlaylists=async()=>globalThis.playlistReferenceTest.playlists, knownPlaylists=()=>globalThis.playlistReferenceTest.playlists",
      ),
      "@/native/waveAccount": stubModule(
        "export const WaveAccount={addListener:()=>({remove(){}})}",
      ),
      "@/perf/perf": stubModule(
        "export const perfMark=(name,detail)=>globalThis.playlistReferenceTest.marks.push(name+detail)",
      ),
      "@/playback/ActionsMenu": stubModule("export const openPlaylistActions=()=>{}"),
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
  const { key, actions, delay } = JSON.parse(props.descriptor);
  assert.deepEqual(actions, {
    select: "Selecionar",
    deletePlaylist: "Excluir",
    more: "Mais",
    cancel: "Cancelar",
  });
  assert.equal(delay, 110);
  const command = (gesture: number, binding = key) =>
    props.onCommand({ nativeEvent: { binding, gesture, action: "select", atMs: 135 } });
  command(1, "old");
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
  await act(async () => tree.unmount());
});
test("a recycled song cannot accept a late action after A to B to A or unmount", async () => {
  const calls: string[] = [];
  let tree!: ReactTestRenderer;
  const card = (identity: string) =>
    createElement(NativeActionTarget, {
      identity,
      title: "same",
      description: "same",
      onOpen: () => {},
      onMore: () => {},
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
  const command = {
    nativeEvent: {
      binding: JSON.parse(first.descriptor).key,
      gesture: 1,
      action: "select",
      atMs: 30,
    },
  };
  await act(async () => tree.update(card("B")));
  await act(async () => tree.update(card("A")));
  first.onCommand(command);
  current().onCommand(command);
  const latest = current();
  command.nativeEvent.binding = JSON.parse(latest.descriptor).key;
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
      onMore() {},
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
  const binding = JSON.parse(current().descriptor).key;
  await act(async () => tree.update(card(true)));
  await act(async () => tree.update(card(false)));
  current().onCommand({ nativeEvent: { binding, gesture: 3, action: "favorite" } });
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
        onMore() {},
        onSelect() {
          calls.push(7);
        },
      }),
    );
  });
  const props = tree.root.findByType("native-menu" as never).props;
  const binding = JSON.parse(props.descriptor).key;
  const select = (gesture: number) =>
    props.onCommand({ nativeEvent: { binding, gesture, action: "select" } });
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
        onMore() {},
        onSelect() {
          selected = true;
        },
      }),
    );
  });
  const props = tree.root.findByType("native-menu" as never).props;
  const { key: binding, actions, destructive, id } = JSON.parse(props.descriptor);
  assert.equal(id, 9);
  assert.equal(actions.playNext, "playNext");
  assert.equal(actions.select, "select");
  assert.equal(actions.favorite, "favorite");
  assert.ok(destructive.includes("delete"));
  const reply = props.onCommand({ nativeEvent: { binding, gesture: 10, action: "select" } });
  props.onTiming({ nativeEvent: { binding, gesture: 11, phase: "open", atMs: 50 } });
  pending.resolve([{ id: 9 }]);
  await reply;
  assert.equal(selected, false);
  await act(async () => tree.unmount());
});
