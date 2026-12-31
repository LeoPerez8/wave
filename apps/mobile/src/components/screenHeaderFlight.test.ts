import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement, Fragment } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// Back's row is as tall as a button, so with small text its one-line title is taller than two lines.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const at = (path: string) => import.meta.resolve(path);
const [{ ScreenHeader }, { endFlight, flights, startFlight }, { FlightLayer }] =
  await loadWithStubs<
    [
      typeof import("./ScreenHeader.tsx"),
      typeof import("../motion/flight.ts"),
      typeof import("../motion/FlightLayer.tsx"),
    ]
  >([at("./ScreenHeader.tsx"), at("../motion/flight.ts"), at("../motion/FlightLayer.tsx")], {
    ...flightStubs,
    "expo-router": stubModule("export const useLocalSearchParams = () => ({ flight: 'page' });"),
    "react-native-safe-area-context": stubModule(
      "export const useSafeAreaInsets = () => ({ top: 30, bottom: 0 });",
    ),
    "@/pageGradient/pageScroll": stubModule(
      "export const usePageScroll = () => null, usePageScrollStart = () => null;",
    ),
    "@/settings/pageGradient": stubModule("export const usePageGradient = () => 'off';"),
    "./BackButton": stubModule("export const BackButton = 'back';"),
    "./CompactTitle": stubModule(
      "export const CompactTitle = 'compact', CompactTitleGround = 'ground';",
    ),
    "./TitleLongPress": stubModule(
      "export const TitlePress = ({ children }) => children, TitleMenuButton = () => null;",
    ),
    "./Text": stubModule("export const Text = 'text', PlainText = 'text';"),
  });

let tree: ReactTestRenderer;
beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout"] });
  Object.assign(phone, { scale: 1, reach: 0, fontScale: 0.85 });
  phone.running.clear();
});
afterEach(async () => {
  await act(async () => {
    tree.unmount();
    endFlight("page");
  });
  phone.fontScale = 1;
  mock.timers.reset();
});

for (const [name, title, titleCarried] of [
  ["Songs", "Songs", undefined],
  ["80s", "Songs of the 80s", "80s"],
] as const)
  test(`"${name}" lands in the title "${title}" under small text`, async () => {
    startFlight("page", {
      parts: {
        name: {
          draw: { text: name },
          from: { at: { left: 24, top: 300, right: 90, bottom: 320 }, size: 20 },
        },
      },
    });
    await act(async () => {
      tree = create(
        createElement(
          Fragment,
          null,
          createElement(FlightLayer),
          createElement(ScreenHeader, { title, titleCarried }),
        ),
        {
          createNodeMock: () => viewAt(() => ({ left: 60, top: 34, right: 200, bottom: 82 })),
        },
      );
    });
    assert.equal(flights.get().get("page")?.stage, "flying");
    if (titleCarried === undefined) return;
    // The page's own copy is unseen under the flying one: Android draws `transparent` in the ink around it.
    const [own] = tree.root.findAll(
      (node) => (node.type as unknown) === "text" && node.props.verbatim === true,
    );
    assert.match(own!.props.style.color, /^#0{6}(?!00)0[1-3]$/);
  });
