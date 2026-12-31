import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement, Fragment } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

type Rect = { left: number; top: number; right: number; bottom: number };
const REST: Record<string, Rect> = {
  cover: { left: 24, top: 120, right: 360, bottom: 456 },
  title: { left: 24, top: 496, right: 190, bottom: 522 },
};
const PAGE: Record<string, Rect> = {
  cover: { left: 24, top: 96, right: 127, bottom: 199 },
};
/** The closing player, as the UI thread has it: how far everything has gone down. */
const player = {
  down: 0,
  off: [] as boolean[],
  opening: new Set<() => void>(),
  waits: (_: () => void): boolean => false,
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __albumDeparture: player });

const [departure, carry, flight, layer, page, album] = await loadWithStubs<
  [
    typeof import("./albumDeparture.tsx"),
    typeof import("./playerCarry.tsx"),
    typeof import("../motion/flight.ts"),
    typeof import("../motion/FlightLayer.tsx"),
    typeof import("../motion/pageFlight.ts"),
    typeof import("./albumFlight.ts"),
  ]
>(
  [
    import.meta.resolve("./albumDeparture.tsx"),
    import.meta.resolve("./playerCarry.tsx"),
    import.meta.resolve("../motion/flight.ts"),
    import.meta.resolve("../motion/FlightLayer.tsx"),
    import.meta.resolve("../motion/pageFlight.ts"),
    import.meta.resolve("./albumFlight.ts"),
  ],
  {
    ...flightStubs,
    "expo-router": stubModule("export const useLocalSearchParams = () => ({});"),
    "./playerMorph": stubModule(`
      const player = globalThis.__albumDeparture;
      export const carryCoverOff = (off) => player.off.push(off);
      export const partNow = (_, rest) => () =>
        ({ ...rest, top: rest.top + player.down, bottom: rest.bottom + player.down });
    `),
    "./sheet": stubModule(`
      export const onNowPlayingOpening = (listener) => {
        const { opening } = globalThis.__albumDeparture;
        opening.add(listener);
        return () => opening.delete(listener);
      };
      export const holdNowPlayingHide = (waits) => {
        globalThis.__albumDeparture.waits = waits;
        return () => {};
      };
    `),
  },
);
const { flights, endFlight } = flight;

let tree: ReactTestRenderer;
const screen = (song: string, key?: string) =>
  createElement(
    Fragment,
    null,
    createElement(layer.FlightLayer),
    createElement(departure.AlbumDeparture),
    ...(["cover", "title"] as const).map((part) =>
      createElement(carry.Carried, {
        part,
        song,
        draw: part === "cover" ? { image: "file:///cover" } : { text: part },
        size: 16,
        style: { testID: `player-${part}` } as object,
      }),
    ),
    key === undefined
      ? null
      : createElement(
          Fragment,
          null,
          createElement(layer.FlightEnd, {
            flight: key,
            part: "cover",
            style: { testID: "page-cover" } as object,
          }),
        ),
  );
const draw = (song: string, key?: string) => act(async () => tree.update(screen(song, key)));
const pass = (ms: number) =>
  act(async () => {
    for (const step of Array.from(phone.running.values())) step(ms);
  });
const decoded = () =>
  act(async () => {
    for (const image of tree.root.findAll((node) => (node.type as unknown) === "image"))
      image.props.onLoad?.();
  });
/** Taps the album's name, and gives the flight its page's push names. */
const tap = async (song = "entry-1") => {
  await act(async () => departure.flyToAlbum(song));
  const query = page.withFlight("", album.PLAYING_ALBUM);
  return new URLSearchParams(query).get("flight") ?? undefined;
};
const aloft = () => flights.get().size;

beforeEach(async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  Object.assign(phone, { scale: 1, reach: 0 });
  phone.running.clear();
  Object.assign(player, { down: 0, off: [] });
  await act(async () => {
    tree = create(screen("entry-1"), {
      createNodeMock: ({ props }) => {
        const id = [(props as { style?: unknown }).style]
          .flat(4)
          .map((one) => (one as { testID?: string } | undefined)?.testID)
          .find(Boolean);
        const [where, part = ""] = (id ?? "").split("-");
        return viewAt(() => (where === "player" ? REST[part] : PAGE[part]));
      },
    });
  });
  carry.setPlayerInFront(true);
  player.off = [];
});
afterEach(async () => {
  await act(async () => {
    tree.unmount();
    for (const key of flights.get().keys()) endFlight(key);
  });
  mock.timers.reset();
});

test("the cover alone leaves, from where the closing player has it", async () => {
  const key = (await tap())!;
  // The page takes a moment, and the player is already on its way down.
  player.down = 90;
  await draw("entry-1", key);
  await decoded();
  const { parts } = flights.get().get(key)!;
  assert.deepEqual(Object.keys(parts), ["cover"]);
  assert.equal(parts["cover"]!.tookOff!.get().top, REST["cover"]!.top + 90);
  assert.equal(player.off.at(-1), true, "the mini player keeps its own cover");
  await pass(540);
  assert.equal(aloft(), 0, "landed, there is nothing left to send home");
  assert.equal(player.off.at(-1), false);
});

test("the player hides for good a frame after the flight landed, not in its middle (#3358)", async () => {
  const waiting: (() => void)[] = [];
  Object.assign(globalThis, { requestAnimationFrame: (run: () => void) => waiting.push(run) });
  let hidden = 0;
  const hide = () => void hidden++;
  assert.equal(player.waits(hide), false, "without a flight it hides at once");
  const key = (await tap())!;
  await draw("entry-1", key);
  await decoded();
  await pass(300);
  assert.equal(player.waits(hide), true);
  await pass(200);
  assert.equal(waiting.length, 0);
  await pass(40);
  assert.equal(waiting.length, 1);
  for (const run of waiting) run();
  assert.equal(hidden, 1);
});

test("the page draws the player's own picture, and keeps it once landed", async () => {
  const seen: unknown[] = [];
  const Page = ({ flight: key, uri }: { flight: string; uri: string }) => {
    seen.push(album.useFlownCover(key, uri));
    return null;
  };
  const key = (await tap())!;
  let pages!: ReactTestRenderer;
  await act(async () => {
    pages = create(createElement(Page, { flight: key, uri: "file:///cover" }));
  });
  await act(async () => endFlight(key));
  await act(async () => pages.update(createElement(Page, { flight: key, uri: "file:///cover" })));
  assert.deepEqual(seen.at(-1), { image: "file:///cover", size: 336 });
  await act(async () => pages.update(createElement(Page, { flight: key, uri: "file:///other" })));
  assert.equal(seen.at(-1), undefined, "another picture is the page's own to draw");
  await act(async () => pages.unmount());
});

test("Now Playing opened again half way takes them back", async () => {
  const key = (await tap())!;
  await draw("entry-1", key);
  await decoded();
  await pass(300);
  assert.equal(album.albumFlightAloft(), true);
  await act(async () => {
    for (const listener of player.opening) listener();
  });
  assert.equal(album.albumFlightAloft(), false);
  assert.ok(Math.abs(flights.get().get(key)!.turned.get() - 300 / 540) < 1e-9);
  await pass(300);
  assert.equal(aloft(), 0);
});

test("Back half way takes the page away and sends them down to the player", async () => {
  const key = (await tap())!;
  await draw("entry-1", key);
  await decoded();
  await pass(300);
  await draw("entry-1");
  assert.equal(flights.get().get(key)?.towards, "from");
  await pass(300);
  assert.equal(aloft(), 0);
});

test("a page scrolled or covered on the way has them there at once; one leaving doesn't", async () => {
  const key = (await tap())!;
  await draw("entry-1", key);
  await decoded();
  await pass(300);
  await act(async () => flight.settleFlight(key));
  assert.equal(aloft(), 0);
  assert.equal(player.off.at(-1), false);
});

test("nothing flies while the player isn't in front, for another song, or with Remove animations", async () => {
  assert.equal(await tap("entry-2"), undefined);
  carry.setPlayerInFront(false);
  assert.equal(await tap(), undefined);
  carry.setPlayerInFront(true);
  phone.scale = 0;
  assert.equal(await tap(), undefined);
  assert.equal(aloft(), 0);
});
