import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  animationCounts,
  loadWithStubs,
  nativeStubs,
  resetAnimationCounts,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ ArtistTabSwipe }] = await loadWithStubs<[typeof import("./ArtistTabSwipe.tsx")]>(
  [import.meta.resolve("./ArtistTabSwipe.tsx")],
  {
    ...nativeStubs(),
    "react-native-gesture-handler": stubModule(`
      export const usePanGesture = config => (globalThis.waveTabPan = config);
      export const GestureDetector = ({ children }) => children;
    `),
    "react-native-worklets": stubModule(
      `export const scheduleOnRN = (fn, ...args) => fn(...args);`,
    ),
  },
);

type Props = Parameters<typeof ArtistTabSwipe>[0];
type Pan = {
  readonly enabled?: boolean;
  readonly onDeactivate: (event: {
    translationX: number;
    velocityX: number;
    canceled: boolean;
  }) => void;
};
const pan = () => (globalThis as unknown as { waveTabPan: Pan }).waveTabPan;

const TABS = [
  { tab: "popular", label: "artistHome" },
  { tab: "discography", label: "discography" },
  { tab: "about", label: "about" },
] as const;

/** The pager around one tab's list, as the artist page draws it, reporting the tabs it changes to. */
const mount = async (current: Props["current"]) => {
  const changes: string[] = [];
  let renders = 0;
  const List = () => {
    renders += 1;
    return createElement("text", null, "list");
  };
  let renderer: ReactTestRenderer | undefined;
  resetAnimationCounts();
  await act(() => {
    renderer = create(
      createElement(ArtistTabSwipe, {
        tabs: TABS,
        current,
        onChange: (tab) => {
          changes.push(tab);
        },
        children: createElement(List),
      } satisfies Props),
    );
  });
  // The pager's own view reports its width, as a layout would.
  const frame = renderer!.root.find(
    (node) => node.type === "view" && typeof node.props.onLayout === "function",
  );
  await act(() => frame.props.onLayout({ nativeEvent: { layout: { width: 400, height: 800 } } }));
  return { renderer: renderer!, changes, renders: () => renders };
};

test("the pager adds nothing to the first frame: no animation, and the open tab's list drawn once", async () => {
  const { renderer, renders } = await mount("popular");
  try {
    assert.deepEqual(animationCounts(), { sharedValues: 0, animatedStyles: 0 });
    assert.equal(renders(), 1);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("a swipe left moves to the next tab and a swipe right to the previous one", async () => {
  const { renderer, changes } = await mount("discography");
  try {
    await act(() => pan().onDeactivate({ translationX: -200, velocityX: 0, canceled: false }));
    await act(() => pan().onDeactivate({ translationX: 200, velocityX: 0, canceled: false }));
    assert.deepEqual(changes, ["about", "popular"]);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("a short drag, a swipe past the last tab or one taken by a sideways scroller changes nothing", async () => {
  const { renderer, changes } = await mount("about");
  try {
    await act(() => pan().onDeactivate({ translationX: -30, velocityX: 0, canceled: false }));
    await act(() => pan().onDeactivate({ translationX: -300, velocityX: 0, canceled: false }));
    await act(() => pan().onDeactivate({ translationX: 300, velocityX: 0, canceled: true }));
    assert.deepEqual(changes, []);
  } finally {
    await act(() => renderer.unmount());
  }
});
