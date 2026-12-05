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

const reactModule = JSON.stringify(import.meta.resolve("react"));

const runtime = stubModule(`
  export const ran = [];
  export const appRuntime = { runPromise: (effect) => { ran.push(effect); return new Promise(() => {}); } };
`);
const snapshot = stubModule(`
  const part = (name) => ({ library: name, peek: () => ({ library: null }) });
  export const homeRecommendationSnapshot = part("Home's turns");
  export const recommendationSnapshot = part("off Home, opening Home's gate");
`);
const remembered = stubModule(`
  export const state = { tiles: [], settings: {} };
  export const djRemembered = { useValue: () => state, set: (next) => Object.assign(state, next) };
`);
const starts = stubModule(`
  export const calls = [];
  export const startDj = (...args) => { calls.push(args); return Promise.resolve("started"); };
`);

const [{ DjCard }, { ran }, rememberedModule, startsModule] = await loadWithStubs<
  [
    typeof import("./DjCard.tsx"),
    { ran: unknown[] },
    { state: { tiles: unknown[]; settings: unknown } },
    { calls: unknown[][] },
  ]
>([import.meta.resolve("./DjCard.tsx"), runtime, remembered, starts], {
  ...nativeStubs(),
  ...iconStubs({
    IconPlus: "IconPlus",
    IconPencil: "IconPencil",
    IconPlayerPlay: "IconPlayerPlay",
  }),
  "@/catalog/ArtistImage": stubModule(`export const ArtistImage = "artistImage";`),
  "@/catalog/grid": stubModule(`export const CELL = 8;`),
  "@/components/TextButton": stubModule(
    `import { createElement } from ${reactModule}; export const TextButton = (props) => createElement("textButton", props, typeof props.children === "function" ? props.children("#fff") : props.children);`,
  ),
  "@/components/RecommendationsFailed": stubModule(
    `export const RecommendationsFailed = "failed";`,
  ),
  "@/dj/djDone": stubModule(
    `export const djDone = (set, close) => ({ run: async (start) => { set("loading"); const result = await start(new AbortController().signal); set(result === "started" ? "idle" : result); if (result === "started") close(); }, cancel: () => {} });`,
  ),
  "@/dj/djRemembered": remembered,
  "@/dj/routes": stubModule(`export const openDj = () => {};`),
  "@/dj/startDj": starts,
  "@/library/runtime": runtime,
  "@/localisation/localisation": stubModule(
    `export const useLocalisation = () => ({ strings: { dj: { title: "DJ", cardDetail: "A queue made from the artists you pick", cardAction: "Pick artists", play: "Play", playCount: (count) => "Play · " + count, starting: "Starting your queue", noSongsFound: "No songs found" }, home: { djCard: { edit: "Edit", selection: (names, more) => names.join(", ") + (more > 0 ? " and " + more + " more" : "") } } } });`,
  ),
  "@/stats/PlayedEntityViews": stubModule(
    `export const usePlayedArtist = (artist) => ({ image: artist });`,
  ),
  "@/motion/Press": stubModule(`export const Press = "cardPress";`),
  "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => "#ffffff";`),
  "./recommendationSnapshot": snapshot,
});

test("the DJ card reads its Library through Home's turns, opening no gate as it mounts", () => {
  let renderer: ReturnType<typeof create> | undefined;
  act(() => {
    renderer = create(createElement(DjCard));
  });
  assert.deepEqual(ran, ["Home's turns"]);
  assert.deepEqual(renderer!.root.findAllByType("textButton" as never), []);
  act(() => renderer!.unmount());
});

test("a remembered selection gives Play and Edit their own actions and starts the remembered DJ queue", async () => {
  const { djArtistTile } = await import("@wave/core");
  const deftones = djArtistTile("Deftones");
  const linkinPark = djArtistTile("Linkin Park");
  assert.ok(deftones && linkinPark);
  const rememberedState = rememberedModule.state;
  rememberedState.tiles = [deftones, linkinPark];
  rememberedState.settings = { newMusic: 0.6 };

  let renderer: ReturnType<typeof create> | undefined;
  act(() => {
    renderer = create(createElement(DjCard));
  });
  const buttons = renderer!.root.findAllByType("textButton" as never);
  assert.deepEqual(
    buttons.map((button) => button.props.label),
    ["Play", "Edit"],
  );
  assert.equal(
    renderer!.root.findByType("cardPress" as never).props.accessibilityLabel,
    "DJ, Deftones, Linkin Park",
  );
  await act(async () => {
    await buttons[0]!.props.onPress();
  });
  assert.deepEqual(startsModule.calls[0]?.slice(0, 2), [
    rememberedState.tiles,
    rememberedState.settings,
  ]);
  act(() => renderer!.unmount());
  rememberedState.tiles = [];
});
