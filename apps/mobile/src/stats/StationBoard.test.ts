import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestInstance } from "react-test-renderer";

import { flightStubs, phone } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
import { stationBoard } from "./stationFlaps.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ StationFlaps, useStationBoard }] = await loadWithStubs<
  [typeof import("./StationBoard.tsx")]
>([import.meta.resolve("./StationBoard.tsx")], {
  ...flightStubs,
  "react-native": stubModule(
    `export const View = "view"; export const PixelRatio = { get: () => 2.75 };`,
  ),
  "react-native-reanimated": stubModule(`
    export * from ${JSON.stringify(flightStubs["react-native-reanimated"])};
    export { default } from ${JSON.stringify(flightStubs["react-native-reanimated"])};
    export const useDerivedValue = (read) => ({ get: read });
    export const useAnimatedReaction = (read, react) => { globalThis.__boardFrame = () => react(read(), null); };`),
  "@/components/Text": stubModule(`export const PlainText = "text";`),
});

const { digits } = stationBoard("21h", "Sábado");
function Board({ inView }: { inView: boolean }) {
  const board = useStationBoard(inView);
  return createElement(StationFlaps, {
    flaps: digits,
    board,
    width: 93,
    height: 112,
    gap: 6,
    ink: "#fff",
  });
}

const styles = (node: ReactTestInstance) =>
  Object.assign({}, ...[node.props.style].flat(3).map((one) => one?.live?.() ?? one));
/** What each upper half behind the falling one shows. */
const shown = (root: ReactTestInstance) =>
  root.findAllByType("text" as never).flatMap((text, at) => {
    const faces = (text.props.children as string).split("\n");
    if (faces.length === 1) return at % 2 === 0 ? faces : [];
    // Over the text is `Faces`, and over it the strip that moves.
    const { transform } = styles(text.parent!.parent!);
    const row = Math.round(-transform[0].translateY / styles(text).lineHeight);
    return at % 4 === 0 ? [faces[row]] : [];
  });
const pass = (ms: number) =>
  act(async () => {
    for (const run of phone.running.values()) run(ms);
    (globalThis as unknown as { __boardFrame: () => void }).__boardFrame();
  });
const mount = async (inView: boolean) => {
  let tree!: ReturnType<typeof create>;
  await act(async () => {
    tree = create(createElement(Board, { inView }));
  });
  const view = (now: boolean) =>
    act(async () => tree.update(createElement(Board, { inView: now })));
  return { tree, view };
};
beforeEach(() => {
  phone.scale = 1;
  phone.running.clear();
});

test("the board keeps its answer until its poster is in view, and runs once", async () => {
  const { tree, view } = await mount(false);
  assert.equal(phone.running.size, 0);
  assert.notDeepEqual(shown(tree.root), ["2", "1"]);
  await view(true);
  assert.equal(phone.running.size, 1);
  await view(false);
  await pass(2990);
  assert.equal(
    tree.root.findAllByType("text" as never).length,
    8,
    "four faces to a flap on its way",
  );
  await pass(10);
  assert.deepEqual(shown(tree.root), ["2", "1"]);
  assert.equal(tree.root.findAllByType("text" as never).length, 4, "two once it has stopped");
  await view(true);
  assert.equal(phone.running.size, 0);
  assert.deepEqual(shown(tree.root), ["2", "1"]);
  await act(async () => tree.unmount());
});

test("with Remove animations it stands on the answer", async () => {
  phone.scale = 0;
  const { tree } = await mount(false);
  assert.deepEqual(shown(tree.root), ["2", "1"]);
  await act(async () => tree.unmount());
});
