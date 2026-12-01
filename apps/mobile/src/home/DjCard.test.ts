import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import { iconStubs, loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// Discover's DJ card is on Home: the Library it reads for its faces is Home's work, so it takes
// Home's turns. Reading it as a screen off Home would (`homeWork.wanted`) open Home's gate the
// moment the card mounts, and every Home job waiting there would run before Home's first frame
// (#1618).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const runtime = stubModule(`
  export const ran = [];
  export const appRuntime = { runPromise: (effect) => { ran.push(effect); return new Promise(() => {}); } };
`);
const snapshot = stubModule(`
  const part = (name) => ({ library: name, peek: () => ({ library: null }) });
  export const homeRecommendationSnapshot = part("Home's turns");
  export const recommendationSnapshot = part("off Home, opening Home's gate");
`);

const [{ DjCard }, { ran }] = await loadWithStubs<
  [typeof import("./DjCard.tsx"), { ran: unknown[] }]
>([import.meta.resolve("./DjCard.tsx"), runtime], {
  ...nativeStubs(),
  ...iconStubs({ IconPlus: "IconPlus" }),
  "@/catalog/ArtistImage": stubModule(`export const ArtistImage = "artistImage";`),
  "@/catalog/grid": stubModule(`export const CELL = 8;`),
  "@/components/TextButton": stubModule(`export const TextButton = "textButton";`),
  "@/dj/djRemembered": stubModule(
    `export const djRemembered = { useValue: () => ({ tiles: [] }) };`,
  ),
  "@/dj/routes": stubModule(`export const openDj = () => {};`),
  "@/library/runtime": runtime,
  "@/localisation/localisation": stubModule(
    `export const useLocalisation = () => ({ strings: { dj: { title: "DJ", cardDetail: "", cardAction: "" } } });`,
  ),
  "@/stats/PlayedEntityViews": stubModule(
    `export const usePlayedArtist = (artist) => ({ image: artist });`,
  ),
  "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => "#ffffff";`),
  "./recommendationSnapshot": snapshot,
});

test("the DJ card reads its Library through Home's turns, opening no gate as it mounts", () => {
  let renderer: ReturnType<typeof create> | undefined;
  act(() => {
    renderer = create(createElement(DjCard));
  });
  assert.deepEqual(ran, ["Home's turns"]);
  act(() => renderer!.unmount());
});
