import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import type { PartyRequestShown } from "./party.ts";
import {
  countingReanimated,
  iconStubs,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ PartyRequestsSection }] = await loadWithStubs<[typeof import("./PartyRequests.tsx")]>(
  [import.meta.resolve("./PartyRequests.tsx")],
  {
    ...nativeStubs(),
    "react-native": stubModule("export const View = 'view', Pressable = 'pressable';"),
    "react-native-reanimated": stubModule(
      `export * from ${JSON.stringify(countingReanimated)}; export { default } from ${JSON.stringify(countingReanimated)}; export const FadeOut = { duration: () => 'fade-out' };`,
    ),
    ...iconStubs({ IconBrandYoutube: "youtube", IconCheck: "check", IconX: "x" }),
    "@/localisation/localisation": stubModule(
      `export const useLocalisation = () => ({ strings: { party: { approve: 'Approve', decline: 'Decline', ytMusic: 'YouTube Music', requestLine: () => 'Guest · Artist', approveRequest: () => 'Approve song', declineRequest: () => 'Decline song', waitingHead: () => 'Waiting' } } });`,
    ),
    "@/motion/MotionSwap": stubModule(`export const MotionSwap = ({ children }) => children;`),
    "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => 'secondary';`),
    "@/overlay/alert": stubModule(`export const confirmAction = async () => true;`),
    "./partySession": stubModule(`export const decideRequest = () => {};`),
    "@/components/IconButton": stubModule(`export const IconButton = () => null;`),
    "@/components/Text": stubModule(`export const Text = () => null;`),
    "@/catalog/Artwork": stubModule(`export const Artwork = () => null;`),
    "@/catalog/CatalogLine": stubModule(`export const SectionHead = () => null;`),
    "@/catalog/SwipeableRow": stubModule(
      `export const SwipeableRow = ({ children }) => children; export const swipeAccessibility = () => ({});`,
    ),
  },
);

const request: PartyRequestShown = {
  id: "r1",
  trackId: "library:1",
  title: "Mar aberto",
  credit: "Caio Reis",
  source: "library",
  guestId: "g1",
  plusOnes: [],
  at: 0,
  token: "token",
  artwork: null,
  guest: "Guest 1",
  more: 0,
  queue: async () => {},
};

test("a visible party request eases out and remaining requests move into its place", async () => {
  let renderer!: ReturnType<typeof create>;
  await act(() => {
    renderer = create(createElement(PartyRequestsSection, { waiting: [request], height: 56 }));
  });
  try {
    const row = renderer.root.findAll(
      (node) => String(node.type) === "view" && node.props.exiting === "fade-out",
    );
    assert.equal(row.length, 1);
    assert.ok(row[0]!.props.layout);
    await act(() =>
      renderer.update(createElement(PartyRequestsSection, { waiting: [], height: 56 })),
    );
    assert.equal(renderer.root.findAll((node) => node.props.exiting === "fade-out").length, 0);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("the section comes in only as its first request arrives in sight", async () => {
  const entrances = async (props: { arriving?: boolean; moving?: boolean }) => {
    let renderer!: ReturnType<typeof create>;
    await act(() => {
      renderer = create(
        createElement(PartyRequestsSection, { waiting: [request], height: 56, ...props }),
      );
    });
    const [section] = renderer.root.findAll((node) => String(node.type) === "view");
    const entering = section!.props.entering !== undefined;
    await act(() => renderer.unmount());
    return entering;
  };
  assert.equal(await entrances({ arriving: true, moving: true }), true);
  assert.equal(await entrances({ moving: true }), false, "drawn again by a scroll, it is there");
  assert.equal(await entrances({ arriving: true }), false, "out of sight, it just lands");
});
