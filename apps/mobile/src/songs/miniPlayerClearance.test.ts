import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { LegendListRef } from "@legendapp/list/react-native";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const phone = { playing: false, visible: true, reduced: false };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, waveClearance: phone });
const [{ useMiniPlayerClearance }] = await loadWithStubs<
  [typeof import("./miniPlayerClearance.ts")]
>([import.meta.resolve("./miniPlayerClearance.ts")], {
  "@/playback/Player": stubModule(
    "export const playbackState = {get:()=>({item:globalThis.waveClearance.playing ? {} : null})};",
  ),
  "@/lib/screenSight": stubModule(
    "export const useScreenSight=()=>({visible:()=>globalThis.waveClearance.visible})",
  ),
  "react-native-reanimated": stubModule(
    "export const useReducedMotion=()=>globalThis.waveClearance.reduced",
  ),
});

test("only a visible song list already at its end follows the first mini player", () => {
  const scrolls: boolean[] = [];
  const state = { contentLength: 1200, scrollLength: 800, scroll: 400 };
  const list = {
    current: {
      getState: () => state,
      scrollToEnd: ({ animated }: { animated: boolean }) => scrolls.push(animated),
    } as unknown as LegendListRef,
  };
  const Screen = ({ paddingBottom }: { paddingBottom: number }) =>
    createElement(
      "list",
      useMiniPlayerClearance(list, { contentContainerStyle: { paddingBottom } }),
    );
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(Screen, { paddingBottom: 100 }));
  });
  const show = (playing: boolean) => {
    phone.playing = playing;
    state.contentLength = playing ? 1308 : 1200;
    act(() => tree.update(createElement(Screen, { paddingBottom: playing ? 208 : 100 })));
  };
  try {
    show(true);
    show(true);
    assert.deepEqual(scrolls, [true]);
    show(false);
    state.scroll = 215;
    show(true);
    show(false);
    state.scroll = 400;
    phone.visible = false;
    show(true);
    show(false);
    phone.visible = true;
    const listNode = tree.root.findByType("list" as never);
    listNode.props.onTouchStart({});
    show(true);
    listNode.props.onTouchEnd({ nativeEvent: { touches: [] } });
    assert.deepEqual(scrolls, [true]);
    show(false);
    phone.reduced = true;
    show(true);
    assert.deepEqual(scrolls, [true, false]);
  } finally {
    act(() => tree.unmount());
  }
});
