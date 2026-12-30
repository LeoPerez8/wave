import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement, Fragment } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import { drawnStyle, flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ PlayerOrLyrics, useLyricsArrival }, carry, flight, layer] = await loadWithStubs<
  [
    typeof import("./PlayerOrLyrics.tsx"),
    typeof import("./playerCarry.tsx"),
    typeof import("../motion/flight.ts"),
    typeof import("../motion/FlightLayer.tsx"),
  ]
>(
  [
    import.meta.resolve("./PlayerOrLyrics.tsx"),
    import.meta.resolve("./playerCarry.tsx"),
    import.meta.resolve("../motion/flight.ts"),
    import.meta.resolve("../motion/FlightLayer.tsx"),
  ],
  {
    ...flightStubs,
    "@/motion/MotionSlot": stubModule(
      `export const enterContent = () => {}, leaveContent = () => {};`,
    ),
  },
);

const COVER = { left: 24, top: 120, right: 360, bottom: 456 };
const HEADER = { left: 24, top: 60, right: 80, bottom: 116 };
let song: string;
let tree: ReactTestRenderer | undefined;

const Lyrics = () => {
  const { lines } = useLyricsArrival();
  return createElement(
    Fragment,
    null,
    createElement(
      layer.FlightEnd,
      {
        flight: carry.LYRICS_FLIGHT,
        part: "cover",
        stays: true,
        radius: 6,
        style: { testID: "header" } as object,
      },
      "small cover",
    ),
    createElement("lines" as never, { style: lines }),
  );
};
const page = (view: "player" | "lyrics") =>
  createElement(
    Fragment,
    null,
    createElement(layer.FlightLayer),
    createElement(PlayerOrLyrics, {
      view,
      inSight: true,
      lyricsName: "Lyrics",
      player: createElement(carry.Carried, {
        part: "cover",
        song,
        draw: { image: `file:///${song}` },
        radius: 16,
        style: { testID: "cover" } as object,
      }),
      lyrics: createElement(Lyrics),
    }),
  );
const show = (view: "player" | "lyrics", carried = true) =>
  act(async () => {
    if (view === "lyrics" && carried)
      flight.startFlight(carry.LYRICS_FLIGHT, { ms: 560, parts: carry.playerParts([0, 0.85]) });
    if (tree) tree.update(page(view));
    else
      tree = create(page(view), {
        createNodeMock: ({ props }) => {
          const id = drawnStyle((props as { style?: unknown }).style)["testID"];
          return viewAt(() => (id === "cover" ? COVER : id === "header" ? HEADER : undefined));
        },
      });
  });
const find = (test: (node: ReactTestInstance) => boolean) => tree!.root.findAll(test);
const place = (id: string) =>
  find(({ type, props }) => String(type) === "view" && drawnStyle(props.style)["testID"] === id)[0];
const images = () => find(({ type }) => String(type) === "image");
const drawn = () => act(async () => images().forEach(({ props }) => props.onLoad()));
const pass = (ms: number) =>
  act(async () => Array.from(phone.running.values()).forEach((tick) => tick(ms)));
/** How much of the player's own page shows, and of the lyrics. */
const faded = () => ({
  player: Number(
    drawnStyle(
      find(({ type }) => String(type) === "view").find(
        (node) =>
          node.findAll(({ props }) => drawnStyle(props.style)["testID"] === "cover").length > 0 &&
          drawnStyle(node.props.style)["opacity"] !== undefined,
      )!.props.style,
    )["opacity"],
  ),
  lyrics: Number(
    drawnStyle(find(({ type }) => String(type) === "lines")[0]?.props.style)["opacity"],
  ),
});

beforeEach(async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  phone.scale = 1;
  phone.running.clear();
  song = "a";
  await show("player");
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  tree = undefined;
  flight.endFlight(carry.LYRICS_FLIGHT);
  mock.timers.reset();
});

test("the cover goes to Lyrics' header while the player leaves and the lyrics come", async () => {
  await show("lyrics");
  await drawn();
  assert.equal(drawnStyle(place("cover")!.props.style)["opacity"], 0);
  assert.equal(drawnStyle(place("header")!.props.style)["opacity"], 0);
  await pass(280);
  assert.equal(faded().player, 0, "the player has gone by the middle");
  assert.ok(faded().lyrics > 0 && faded().lyrics < 1);
  await pass(280);
  assert.equal(images().length, 0);
  assert.equal(drawnStyle(place("header")!.props.style)["opacity"], 1);
  assert.equal(faded().lyrics, 1);
});

test("the player's own takes no touch or focus once Lyrics is asked for, and the other way", async () => {
  await show("lyrics");
  const reachable = (id: string) =>
    find(({ props }) => props?.importantForAccessibility === "no-hide-descendants").every(
      (node) => node.findAll(({ props }) => drawnStyle(props.style)["testID"] === id).length === 0,
    );
  assert.deepEqual([reachable("cover"), reachable("header")], [false, true]);
  await drawn();
  await pass(560);
  await show("player");
  assert.deepEqual([reachable("cover"), reachable("header")], [true, false]);
});

test("back, the song playing by then flies to the player and the lyrics stay until it lands", async () => {
  await show("lyrics");
  await drawn();
  await pass(560);
  song = "b";
  await show("lyrics", false);
  await show("player");
  assert.deepEqual(images()[0]!.props.source, { uri: "file:///b" });
  await drawn();
  await pass(280);
  assert.ok(place("header"), "the lyrics leave with the flight");
  await pass(280);
  assert.equal(place("header"), undefined);
  assert.equal(drawnStyle(place("cover")!.props.style)["opacity"], 1);
  assert.equal(faded().player, 1);
});

test("Back in the middle turns it round from where it is", async () => {
  await show("lyrics");
  await drawn();
  await pass(200);
  await show("player");
  assert.equal(images().length, 1);
  await pass(200);
  assert.equal(images().length, 0);
  assert.equal(place("header"), undefined);
});

test("with animations removed, and without a flight, the view changes at once", async () => {
  phone.scale = 0;
  await show("lyrics");
  assert.equal(images().length, 0);
  assert.equal(faded().lyrics, 1);
  await show("player");
  assert.equal(place("header"), undefined);
  assert.equal(faded().player, 1);
  phone.scale = 1;
  await show("lyrics", false);
  assert.equal(faded().lyrics, 1);
  await show("player");
  assert.equal(place("header"), undefined);
});
