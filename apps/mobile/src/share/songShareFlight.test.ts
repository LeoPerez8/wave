import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement, Fragment } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const playing = { id: "entry-1" };
Object.assign(globalThis, { __playing: playing });
const react = JSON.stringify(import.meta.resolve("react"));

const modules = [
  import.meta.resolve("./SongShareLayer.tsx"),
  import.meta.resolve("./songShare.ts"),
  import.meta.resolve("../nowPlaying/playerCarry.tsx"),
  import.meta.resolve("../motion/FlightLayer.tsx"),
] as const;
const [{ SongShareLayer }, songShare, carry, layer] = await loadWithStubs<
  [
    typeof import("./SongShareLayer.tsx"),
    typeof import("./songShare.ts"),
    typeof import("../nowPlaying/playerCarry.tsx"),
    typeof import("../motion/FlightLayer.tsx"),
  ]
>(modules, {
  ...stubImports(
    [import.meta.resolve("./songShare.ts")],
    /^(react|@wave\/core|@wave\/client\/externalStore|\.\/shareArrival|@\/motion\/flight|@\/nowPlaying\/playerCarry)$/,
    {
      "@/playback/Player": { playbackState: "({ get: () => ({ item: globalThis.__playing }) })" },
      "@/playback/Queue": { queueState: "({ get: () => null })" },
      "@/settings/ytMusic": { ytMusicEnabled: "() => false" },
    },
  ),
  ...flightStubs,
  "@/motion/MotionSlot": stubModule(`export const enterContent = "enter", leaveContent = "leave";`),
  // The sheet's card, as far as the flight goes: where the cover lands.
  "./SongSharePreview": stubModule(`
    import { createElement, useEffect } from ${react};
    import { endFlight } from "@/motion/flight";
    import { FlightEnd } from "@/motion/FlightLayer";
    export const SongSharePreview = ({ leaving }) => (useEffect(() => () => endFlight("songShare"), []), createElement("sheet", { leaving },
      createElement(FlightEnd, { flight: "songShare", part: "cover", stays: true, radius: 6, style: { testID: "card" } })));
  `),
});

const COVER = { left: 24, top: 120, right: 360, bottom: 456 };
const CARD = { left: 108, top: 250, right: 276, bottom: 418 };
const SONG = { title: "Song", artist: "Artist", artworkUri: "file:///cover", palette: null };
let tree: ReactTestRenderer | undefined;

const page = () =>
  createElement(
    Fragment,
    null,
    createElement(layer.FlightLayer),
    createElement(carry.Carried, {
      part: "cover",
      song: playing.id,
      draw: { image: "file:///cover" },
      radius: 16,
      style: { testID: "cover" } as object,
    }),
    createElement(SongShareLayer),
  );
const named = (type: string) => tree!.root.findAll((node) => (node.type as unknown) === type);
const copies = () => named("image").length;
const entrance = () =>
  named("view").find(({ props }) => props.entering !== undefined)?.props.entering;
const wait = (ms: number) =>
  act(async () => {
    mock.timers.tick(ms);
    for (const step of Array.from(phone.running.values())) step(ms);
  });
const run = (work: () => void) => act(async () => work());
const open = async () => {
  await run(() => songShare.shareNowPlaying(SONG, null, null));
  await run(() => named("image")[0]?.props.onLoad());
};

beforeEach(async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  Object.assign(phone, { scale: 1 });
  playing.id = "entry-1";
  carry.setPlayerInFront(true);
  await act(async () => {
    tree = create(page(), {
      createNodeMock: (element) => {
        const { style } = element.props as { style?: unknown };
        const id = [style]
          .flat(3)
          .map((one) => (one as { testID?: string } | undefined)?.testID)
          .find(Boolean);
        return viewAt(() => (id === "cover" ? COVER : id === "card" ? CARD : undefined));
      },
    });
  });
});
afterEach(async () => {
  await act(async () => {
    songShare.closeSongShare();
    tree?.unmount();
  });
  phone.running.clear();
  mock.timers.reset();
});

test("Share carries the player's cover to the card, and Close carries it back before the sheet goes", async () => {
  await open();
  assert.equal(named("sheet").length, 1, "the sheet opens with the tap");
  assert.equal(copies(), 1);
  assert.equal(entrance(), undefined, "the flight brings it in, not a fade");
  await wait(640);
  assert.equal(copies(), 0, "it landed");

  await run(songShare.leaveSongShare);
  assert.equal(named("sheet")[0]!.props.leaving, true);
  await run(() => named("image")[0]?.props.onLoad());
  await wait(320);
  assert.equal(named("sheet").length, 1, "it follows the cover home");
  await wait(320);
  assert.equal(named("sheet").length, 0);
});

test("Close half way turns the cover round, and Share again sends it on", async () => {
  await open();
  await wait(320);
  await run(songShare.leaveSongShare);
  await wait(160);
  assert.equal(named("sheet").length, 1);
  await run(() => songShare.shareNowPlaying(SONG, null, null));
  await wait(640);
  assert.equal(named("sheet").length, 1, "the card stays open");
  assert.equal(copies(), 0);
});

test("a destination tapped before Close neither draws the card nor keeps the sheet open", async () => {
  await open();
  await wait(640);
  await run(songShare.leaveSongShare);
  await run(() => named("image")[0]?.props.onLoad());
  await wait(160);
  assert.equal(await songShare.landSongShare(), false);
  assert.equal(copies(), 1, "the cover is still on its way home");
  await wait(480);
  assert.equal(named("sheet").length, 0);
});

test("a destination tapped on the way to the card lands the cover before it's drawn", async () => {
  Object.assign(globalThis, { requestAnimationFrame: (done: () => void) => done() });
  await open();
  await wait(320);
  await act(async () => assert.equal(await songShare.landSongShare(), true));
  assert.equal(copies(), 0);
  assert.equal(named("sheet").length, 1);
});

test("the sheet only fades when the player isn't in front, and when it moved on to another song", async () => {
  carry.setPlayerInFront(false);
  await open();
  assert.equal(copies(), 0);
  assert.equal(entrance(), "enter");
  await run(songShare.leaveSongShare);
  assert.equal(named("sheet").length, 0);

  carry.setPlayerInFront(true);
  await open();
  await wait(640);
  playing.id = "entry-2";
  await act(async () => tree!.update(page()));
  await run(songShare.leaveSongShare);
  assert.equal(copies(), 0);
  assert.equal(named("sheet").length, 0);
});

test("with Remove animations it opens and closes at once", async () => {
  phone.scale = 0;
  await open();
  assert.equal(copies(), 0);
  assert.equal(named("sheet").length, 1);
  await run(songShare.leaveSongShare);
  assert.equal(named("sheet").length, 0);
});
