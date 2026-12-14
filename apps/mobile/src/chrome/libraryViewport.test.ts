import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import { pressedRect } from "../motion/pressedRect.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ LibraryViewport }] = await loadWithStubs<[typeof import("./LibraryViewport.tsx")]>(
  [import.meta.resolve("./LibraryViewport.tsx")],
  {
    ...nativeStubs(),
    expo: stubModule('export const requireNativeView = () => "entries"'),
    "react-native": stubModule("export const processColor = () => 42"),
    "@/theme/useThemeColor": stubModule("export const useThemeColor = () => ['a','b','c','d']"),
    "@/settings/longPressDelay": stubModule("export const useLongPressDelayMs = () => 110"),
    "@/motion/pressedRect": stubModule(
      `export * from ${JSON.stringify(import.meta.resolve("../motion/pressedRect.ts"))}`,
    ),
  },
);

test("one Library viewport keeps real entries on return and accepts current actions only once", async () => {
  const calls: unknown[] = [];
  const screen = (count: number) =>
    createElement(LibraryViewport, {
      language: "en",
      entries: [
        {
          id: "playlists",
          label: "Playlists",
          count,
          changed: "Invite",
          onPress: () => calls.push(count),
          onLongPress: () => calls.push(pressedRect()),
        },
        { id: "followed", label: "Followed artists", onPress: () => calls.push("followed") },
      ],
    });
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(screen(3));
  });
  try {
    const host = tree.root.findByType("entries" as never);
    const before = JSON.parse(host.props.snapshot);
    assert.equal(before.rows[0].description, "Playlists, 3, Invite");
    assert.equal(before.rows[1].hold, false);
    await act(() => tree.update(screen(3)));
    assert.equal(JSON.parse(host.props.snapshot).revision, before.revision);
    const old = host.props.onAction;
    await act(() => tree.update(screen(4)));
    const { revision } = JSON.parse(host.props.snapshot);
    const rect = { left: 24, top: 100, right: 340, bottom: 156 };
    const event = { revision, id: "playlists", requestId: 2, action: "press", ...rect };
    old({ nativeEvent: { ...event, revision: before.revision } });
    const send = (props: object) => host.props.onAction({ nativeEvent: { ...event, ...props } });
    send({ revision: before.revision });
    send({});
    send({});
    send({ requestId: 3, action: "hold" });
    send({ requestId: 4, id: "followed", action: "hold" });
    send({ requestId: 5, id: "followed" });
    assert.deepEqual(calls, [4, rect, "followed"]);
  } finally {
    await act(() => tree.unmount());
  }
});
