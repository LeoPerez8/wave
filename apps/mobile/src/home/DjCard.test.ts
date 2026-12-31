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
  export const state={library:null};
  const part = (name) => ({ library: name, peek: () => state });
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
const routes = stubModule(`export const calls=[];export const openDj=()=>{calls.push("open")};`);
const jamCard = stubModule(`
  export const state = { card: null, mode: "dj", switchable: false };
  export const useDjMode = () => ({mode: state.card ? "jam" : state.mode, switchable: state.switchable});
  export const setDjMode = mode => {state.mode=mode};
  export const useDjCardJam = () => state.card;
`);

const [
  { DjCard },
  { ran },
  rememberedModule,
  startsModule,
  jamModule,
  routesModule,
  snapshotModule,
] = await loadWithStubs<
  [
    typeof import("./DjCard.tsx"),
    { ran: unknown[] },
    { state: { tiles: unknown[]; settings: unknown } },
    { calls: unknown[][]; jamCalls: unknown[][]; outcome: { next: string } },
    { state: { card: unknown; mode: string; switchable: boolean } },
    { calls: string[] },
    { state: { library: unknown } },
  ]
>([import.meta.resolve("./DjCard.tsx"), runtime, remembered, starts, jamCard, routes, snapshot], {
  ...nativeStubs(),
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
  "@/dj/djDone": stubModule(
    `export const djDone = (set, close) => ({ run: async (start) => { set("loading"); const result = await start(new AbortController().signal); set(result === "started" ? "idle" : result); if (result === "started") close(); }, cancel: () => {} });`,
  ),
  "@/dj/djRemembered": remembered,
  "@/dj/djJam": jamCard,
  "@/dj/jamPersonLook": stubModule(
    `export const usePersonLook = () => (person) => person.owner ? { name: "You", photo: "own.jpg" } : { name: person.orbit.name, photo: person.orbit.photo };`,
  ),
  "@/settings/AccountPhoto": stubModule(`export const AccountPhoto = "accountPhoto";`),
  "@/dj/routes": routes,
  "@/dj/startDj": starts,
  "@/library/runtime": runtime,
  "@/localisation/localisation": stubModule(
    `export const useLocalisation = () => ({ strings: { dj: { title: "DJ", jamPickPeople:"Pick 2 to 6 people", jamDetail:"Mix your tastes",searchPlaceholder:"Artists",modeJam:"Jam",modes:"DJ or Jam", cardDetail: "A queue made from the artists you pick", play: "Play", playCount: (count) => "Play · " + count, starting: "Starting your queue", noSongsFound: "No songs found" }, home: { djCard: { selection: (names, more) => names.join(", ") + (more > 0 ? " and " + more + " more" : ""), jam: (names, more) => "Jam with " + names.join(", ") + (more > 0 ? " and " + more + " more" : "") } }, playbackText: { couldntLoadRecommendations:"Could not load",tryAgain:"Try again",jamYou: "you" } } });`,
  ),
  "@/stats/PlayedEntityViews": stubModule(
    `export const usePlayedArtist = (artist) => ({ image: artist });`,
  ),
  "@/motion/Press": stubModule(`export const Press = "cardPress";`),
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
  const button = renderer!.root.findByType("textButton" as never);
  assert.equal(button.props.label, "Play");
  act(() => {
    button.props.onPress();
  });
  assert.equal(routesModule.calls.length, 1);
  assert.equal(startsModule.calls.length, 0);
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
  const iconFrame = () =>
    buttons[0]!.find(
      (node) => node.type === ("view" as never) && typeof node.props.entering === "function",
    );
  const play = iconFrame();
  act(() => {
    buttons[0]!.props.onPress();
  });
  const spinner = iconFrame();
  assert.notEqual(spinner, play);
  assert.equal(spinner.props.entering().initialValues.opacity, 0);
  assert.equal(buttons[0]!.props.disabled, true);
  assert.equal(spinner.findAllByType("activityIndicator" as never).length, 1);
  await act(async () => {});
  assert.equal(buttons[0]!.props.disabled, false);
  assert.notEqual(iconFrame(), spinner);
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
  const failed = () =>
    renderer!.root.findAllByProps({ variant: "footnote" }).at(-1)!.props.children ===
    "Could not load";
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
    const retry = renderer!.root.findByType("textButton" as never);
    assert.equal(retry.props.label, "Play");
    assert.equal(retry.props.accessibilityLabel, "Could not load. Try again");
    assert.equal(retry.props.accessibilityLiveRegion, "polite");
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

test("the Home switch keeps an unready Jam separate from a playable artist selection", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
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
    act(() => t.mock.timers.tick(300));
    assert.equal(renderer!.root.findAllByType("artistImage" as never).length, 0);
    const before = routesModule.calls.length;
    act(() => {
      renderer!.root.findByType("textButton" as never).props.onPress();
    });
    assert.equal(routesModule.calls.length, before + 1);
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

test("switching modes keeps the same header rows and single-line summary with zero to four faces", async () => {
  const { djArtistTile } = await import("@wave/core");
  const screen = globalThis as typeof globalThis & {
    waveWindowWidth?: number;
    waveFontScale?: number;
  };
  const users = ["Bia", "Caio", "Jo", "Ana"].map((name) => ({
    id: name,
    owner: false,
    orbit: { accountId: name, name, photo: null },
  }));
  jamModule.state.switchable = true;
  let renderer: ReturnType<typeof create> | undefined;
  try {
    for (const [width, fontScale] of [
      [364, 1],
      [400, 1.6],
      [400, 1],
    ] as const) {
      screen.waveWindowWidth = width;
      screen.waveFontScale = fontScale;
      const layouts = [];
      for (const mode of ["dj", "jam"]) {
        for (const count of [0, 2, 4]) {
          const people = users.slice(0, count);
          jamModule.state.mode = mode;
          jamModule.state.card =
            mode === "jam" && count ? { people, faces: people, members: [] } : null;
          rememberedModule.state.tiles = users.slice(0, count).map((p) => djArtistTile(p.id));
          act(() => {
            renderer = create(createElement(DjCard));
          });
          const root = renderer!.root;
          const surfaces = root
            .findAllByType("view" as never)
            .filter((view) => view.props.className?.split(" ").includes("bg-surface"));
          assert.equal(
            surfaces.length,
            count + 1,
            "the card and each photo ring share the theme surface",
          );
          assert.equal(root.findByProps({ variant: "title2" }).props.tone, "foreground");
          assert.equal(root.findByProps({ variant: "footnote" }).props.tone, "foreground");
          assert.equal(root.findByType("modes" as never).props.neutral, "card");
          for (const view of root.findAllByType("view" as never)) {
            assert.equal(view.props.style?.backgroundImage, undefined);
            assert.equal(view.props.style?.experimental_backgroundImage, undefined);
          }
          const summary = root.findByProps({ variant: "footnote" });
          const rows = root
            .findAllByType("view" as never)
            .filter(
              (v) =>
                v.props.pointerEvents === "box-none" && v.props.className?.includes("flex-row"),
            );
          const button = root.findByType("textButton" as never);
          assert.equal(
            button.props.label,
            mode === "jam" && count === 0 ? "Pick 2 to 6 people" : "Play",
          );
          layouts.push([
            rows.length,
            summary.props.numberOfLines,
            button.props.style.backgroundColor,
          ]);
          act(() => renderer!.unmount());
        }
      }
      assert.deepEqual(
        layouts,
        layouts.map(() => [width === 400 && fontScale === 1 ? 1 : 2, 1, "#ffffff"]),
      );
    }
  } finally {
    delete screen.waveWindowWidth;
    delete screen.waveFontScale;
    jamModule.state.mode = "dj";
    jamModule.state.switchable = false;
    jamModule.state.card = null;
    rememberedModule.state.tiles = [];
  }
});

test("Home plays the visible artist fallback without saving it as a DJ choice", async () => {
  const artists = ["Bia", "Caio", "Marina"].map((name, id) => ({
    id: id + 1,
    name,
    thumbPath: null,
    artworkPath: null,
  }));
  snapshotModule.state.library = { topArtists: artists, artists };
  let renderer: ReturnType<typeof create> | undefined;
  try {
    act(() => {
      renderer = create(createElement(DjCard));
    });
    const root = renderer!.root;
    assert.equal(root.findByProps({ variant: "footnote" }).props.children, "Bia, Caio and 1 more");
    await act(async () => {
      await root.findByType("textButton" as never).props.onPress();
    });
    const call = startsModule.calls.at(-1)!;
    assert.deepEqual(
      (call[0] as { name: string }[]).map((t) => t.name),
      artists.map((a) => a.name),
    );
    assert.deepEqual(call[3], { remember: false });
    assert.deepEqual(rememberedModule.state.tiles, []);
  } finally {
    snapshotModule.state.library = null;
    act(() => renderer!.unmount());
  }
});
