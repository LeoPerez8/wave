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
  export const jamCalls = [];
  export const outcome = { next: "started" };
  export const startDj = (...args) => { calls.push(args); return Promise.resolve(outcome.next); };
  export const startJam = (...args) => { jamCalls.push(args); return Promise.resolve("started"); };
`);
const jamCard = stubModule(`
  export const state = { card: null, mode: "dj", switchable: false };
  export const useDjMode = () => ({mode: state.card ? "jam" : state.mode, switchable: state.switchable});
  export const setDjMode = mode => {state.mode=mode};
  export const useDjCardJam = () => state.card;
`);

const [{ DjCard }, { ran }, rememberedModule, startsModule, jamModule] = await loadWithStubs<
  [
    typeof import("./DjCard.tsx"),
    { ran: unknown[] },
    { state: { tiles: unknown[]; settings: unknown } },
    { calls: unknown[][]; jamCalls: unknown[][]; outcome: { next: string } },
    { state: { card: unknown; mode: string; switchable: boolean } },
  ]
>([import.meta.resolve("./DjCard.tsx"), runtime, remembered, starts, jamCard], {
  ...nativeStubs(),
  "expo-image": stubModule(`export const Image="image";`),
  "@/library/artistPhotos": stubModule(`export const useArtistPhoto=()=>null;`),
  "@/components/SegmentedControl": stubModule(`export const SegmentedControl="modes";`),
  ...iconStubs({
    IconPlus: "IconPlus",
    IconPlayerPlay: "IconPlayerPlay",
  }),
  "@/catalog/ArtistImage": stubModule(`export const ArtistImage = "artistImage";`),
  "@/catalog/grid": stubModule(`export const CELL = 8;export const grid={margin:24};`),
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
  "@/dj/djJam": jamCard,
  "@/dj/jamPersonLook": stubModule(
    `export const usePersonLook = () => (person) => person.owner ? { name: "You", photo: "own.jpg" } : { name: person.orbit.name, photo: person.orbit.photo };`,
  ),
  "@/settings/AccountPhoto": stubModule(`export const AccountPhoto = "accountPhoto";`),
  "@/dj/routes": stubModule(`export const openDj = () => {};`),
  "@/dj/startDj": starts,
  "@/library/runtime": runtime,
  "@/localisation/localisation": stubModule(
    `export const useLocalisation = () => ({ strings: { dj: { title: "DJ", jamPickPeople:"Pick 2 to 6 people", jamDetail:"Mix your tastes",searchPlaceholder:"Artists",modeJam:"Jam",modes:"DJ or Jam", cardDetail: "A queue made from the artists you pick", cardAction: "Pick artists", play: "Play", playCount: (count) => "Play · " + count, starting: "Starting your queue", noSongsFound: "No songs found" }, home: { djCard: { selection: (names, more) => names.join(", ") + (more > 0 ? " and " + more + " more" : ""), jam: (names, more) => "Jam with " + names.join(", ") + (more > 0 ? " and " + more + " more" : "") } }, playbackText: { jamYou: "you" } } });`,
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
  assert.equal(
    renderer!.root.findAllByType("modes" as never).length,
    0,
    "no Jam switch for guests",
  );
  assert.deepEqual(renderer!.root.findAllByType("textButton" as never), []);
  act(() => renderer!.unmount());
});

test("a remembered selection gives Play the only action and starts the remembered DJ queue", async () => {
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
    ["Play"],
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

test("a failed start's line goes when the settings, the artists or the mode change", async () => {
  const { djArtistTile } = await import("@wave/core");
  const tiles = ["Deftones", "Linkin Park"].map((name) => djArtistTile(name));
  const remembered = rememberedModule.state;
  let renderer: ReturnType<typeof create> | undefined;
  const failed = () => renderer!.root.findAllByType("failed" as never).length > 0;
  /** Play fails with DJ as it's now; then [change] and a redraw. */
  const failThen = async (change: () => void) => {
    remembered.tiles = [tiles[0]];
    remembered.settings = { newMusic: 0.6 };
    jamModule.state.card = null;
    startsModule.outcome.next = "failed";
    act(() => {
      renderer = create(createElement(DjCard, { key: "card" }));
    });
    await act(async () => {
      await renderer!.root.findByType("textButton" as never).props.onPress();
    });
    assert.equal(failed(), true);
    change();
    act(() => renderer!.update(createElement(DjCard, { key: "card" })));
    assert.equal(failed(), false);
    // Back as it was when it failed: that failure is over.
    remembered.tiles = [tiles[0]];
    remembered.settings = { newMusic: 0.6 };
    jamModule.state.card = null;
    act(() => renderer!.update(createElement(DjCard, { key: "card" })));
    assert.equal(failed(), false);
    act(() => renderer!.unmount());
  };
  try {
    await failThen(() => (remembered.settings = { newMusic: 0.2 }));
    await failThen(() => (remembered.tiles = tiles));
    await failThen(() => {
      const people = ["Marina", "Caio"].map((name) => ({
        id: name,
        owner: false,
        orbit: { accountId: name, name, photo: null },
      }));
      jamModule.state.card = { people, faces: people, members: [] };
    });
  } finally {
    startsModule.outcome.next = "started";
    remembered.tiles = [];
    jamModule.state.card = null;
    startsModule.calls.length = 0;
  }
});

test("left in Jam, the card shows the people picked and its Play starts their Jam", async () => {
  const person = (id: string, name: string) => ({
    id,
    owner: false,
    orbit: { accountId: id, name, photo: `${id}.jpg` },
  });
  const you = { id: "you", owner: true };
  const people = [you, person("acc-marina", "Marina"), person("acc-caio", "Caio")];
  const members = [{ owner: true }, { accountId: "acc-marina" }, { accountId: "acc-caio" }];
  jamModule.state.card = { people, faces: people, members };
  rememberedModule.state.settings = { newMusic: 0.2 };

  let renderer: ReturnType<typeof create> | undefined;
  act(() => {
    renderer = create(createElement(DjCard));
  });
  assert.deepEqual(
    renderer!.root.findAllByType("accountPhoto" as never).map((photo) => photo.props.name),
    ["Marina", "You", "Caio"],
  );
  assert.deepEqual(renderer!.root.findAllByType("artistImage" as never), []);
  assert.equal(
    renderer!.root.findByType("cardPress" as never).props.accessibilityLabel,
    "DJ, Jam with you, Marina and 1 more",
  );
  const buttons = renderer!.root.findAllByType("textButton" as never);
  assert.deepEqual(
    buttons.map((button) => button.props.label),
    ["Play"],
  );
  await act(async () => {
    await buttons[0]!.props.onPress();
  });
  assert.deepEqual(startsModule.jamCalls[0]?.slice(0, 2), [members, { newMusic: 0.2 }]);
  assert.equal(startsModule.calls.length, 0);
  assert.equal(buttons[0]!.props.style.backgroundColor, "#ffffff");
  assert.equal(buttons[0]!.props.ink, "#000000");
  act(() => renderer!.unmount());
  jamModule.state.card = null;
});

test("the Home switch keeps an unready Jam separate from a playable artist selection", async () => {
  const { djArtistTile } = await import("@wave/core");
  rememberedModule.state.tiles = [djArtistTile("Deftones")];
  jamModule.state.switchable = true;
  let renderer: ReturnType<typeof create> | undefined;
  act(() => {
    renderer = create(createElement(DjCard));
  });
  try {
    const mode = () => renderer!.root.findByType("modes" as never);
    const change = (id: string) =>
      act(() => {
        mode().props.onSelect(id);
        renderer!.update(createElement(DjCard));
      });
    assert.equal(mode().props.selected, "dj");
    change("jam");
    assert.equal(jamModule.state.mode, "jam");
    assert.equal(mode().props.selected, "jam");
    assert.equal(renderer!.root.findAllByType("artistImage" as never).length, 0);
    assert.equal(renderer!.root.findAllByType("textButton" as never).length, 0);
    assert.match(
      renderer!.root.findByType("cardPress" as never).props.accessibilityLabel,
      /Pick 2 to 6 people/,
    );
    change("dj");
    const button = renderer!.root.findByType("textButton" as never);
    assert.equal(button.props.style.backgroundColor, "#ffffff");
    assert.equal(button.props.ink, "#000000");
    assert.equal(
      renderer!.root.findByType("cardPress" as never).props.accessibilityLabel,
      "DJ, Deftones",
    );
  } finally {
    act(() => renderer!.unmount());
    jamModule.state.mode = "dj";
    jamModule.state.switchable = false;
    rememberedModule.state.tiles = [];
  }
});
