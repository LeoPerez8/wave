import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { PlaylistRow } from "@wave/client";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
const state = { account: "one", marks: [] as string[] };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, playlistReferenceTest: state });
const [{ PlaylistReferenceView, NativeActionTarget }] = await loadWithStubs<
  [typeof import("./PlaylistReferenceView.tsx")]
>([import.meta.resolve("./PlaylistReferenceView.tsx")], {
  expo: stubModule('export const requireNativeView=()=>"native-menu"'),
  "react-native": stubModule(
    'export const View="view",processColor=()=>123,StyleSheet={absoluteFill:{}}',
  ),
  "@/localisation/localisation": stubModule(
    'export const useLocalisation=()=>({strings:{settings:{more:"Mais"},playlists:{cancel:"Cancelar"}}})',
  ),
  "@/native/waveAccount": stubModule("export const WaveAccount={addListener:()=>({remove(){}})}"),
  "@/perf/perf": stubModule(
    "export const perfMark=(name,detail)=>globalThis.playlistReferenceTest.marks.push(name+detail)",
  ),
  "@/playback/ActionsMenu": stubModule("export const openPlaylistActions=()=>{}"),
  "@/playback/itemActions": stubModule(
    'export const useItemActions=(_,opts)=>[{action:"select",label:"Selecionar",onPress:opts.onSelect},{action:"fixSongs",waiting:true},{action:"deletePlaylist",destructive:true}]',
  ),
  "@/settings/longPressDelay": stubModule("export const useLongPressDelayMs=()=>110"),
  "@/sync/waveSignedIn": stubModule(
    "export const waveAccountNow=()=>globalThis.playlistReferenceTest.account",
  ),
  "@/theme/useThemeColor": stubModule('export const useThemeColor=()=>["white","black"]'),
});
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
  assert.deepEqual(actions, { select: "Selecionar", more: "Mais", cancel: "Cancelar" });
  assert.equal(delay, 110);
  const command = (gesture: number, binding = key) =>
    props.onCommand({ nativeEvent: { binding, gesture, action: "select", atMs: 135 } });
  command(1, "old");
  command(1);
  command(1);
  state.account = "two";
  command(2);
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
