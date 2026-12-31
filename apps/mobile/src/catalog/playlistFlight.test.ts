import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement, Fragment, useLayoutEffect } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import { flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// A playlist opens from its mosaic: the row's small covers part, grow and become the page's cover,
// and stay until the page's own have loaded.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const at = (path: string) => import.meta.resolve(path);
const [{ PlaylistCover, usePlaylistSource }, { flights, endFlight }, layer, { withFlight }] =
  await loadWithStubs<
    [
      typeof import("./playlistFlight.tsx"),
      typeof import("../motion/flight.ts"),
      typeof import("../motion/FlightLayer.tsx"),
      typeof import("../motion/pageFlight.ts"),
    ]
  >(
    [
      at("./playlistFlight.tsx"),
      at("../motion/flight.ts"),
      at("../motion/FlightLayer.tsx"),
      at("../motion/pageFlight.ts"),
    ],
    {
      ...flightStubs,
      "expo-router": stubModule(
        "export const useLocalSearchParams = () => ({ flight: globalThis.__pageFlight });",
      ),
      "./Mosaic": stubModule("export const Mosaic = 'mosaic';"),
      "./grid": stubModule("export const CELL = 8, grid = { margin: 24 };"),
    },
  );

const FOUR = ["a", "b", "c", "d"];
let source: ReturnType<typeof usePlaylistSource>;
function Row({ paths }: { paths: readonly string[] }) {
  const now = usePlaylistSource(
    { id: 1, covers: paths.map((path) => `${path}-large`) },
    { name: "Mix", nameSize: 15, count: "73 songs", paths, size: 48, radius: 3 },
  );
  const { cover, title, figure } = now;
  useLayoutEffect(() => {
    source = now;
  });
  const part = (ref: unknown) => createElement("from" as never, { ref } as never);
  return createElement(Fragment, null, part(cover), part(title), part(figure));
}
let tree: ReactTestRenderer;
const draw = (paths: readonly string[], flight?: string) => {
  Object.assign(globalThis, { __pageFlight: flight });
  return act(async () =>
    tree.update(
      createElement(
        Fragment,
        null,
        createElement(layer.FlightLayer),
        createElement(Row, { paths }),
        flight === undefined
          ? null
          : createElement(
              layer.FlightEnd,
              { flight, part: "cover" } as never,
              createElement(PlaylistCover, {
                small: paths,
                paths: paths.map((path) => `${path}-large`),
                size: 336,
              }),
            ),
      ),
    ),
  );
};
const pass = (ms: number) =>
  act(async () => {
    Array.from(phone.running.values()).forEach((tick) => tick(ms));
  });
const mosaics = (large: boolean) =>
  tree.root.findAll(
    ({ type, props }: ReactTestInstance) =>
      (type as unknown) === "mosaic" && props.paths[0].endsWith("-large") === large,
  );
const loaded = (large: boolean) =>
  act(async () => {
    for (const { props } of mosaics(large)) props.onReady?.();
  });
const tap = async () => {
  await act(async () => source.fly());
  return new URLSearchParams(withFlight("", "playlist:1")).get("flight") ?? undefined;
};

beforeEach(async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  Object.assign(phone, { scale: 1, reach: 0 });
  phone.running.clear();
  await act(async () => {
    tree = create(createElement(Fragment), {
      createNodeMock: ({ type }) =>
        viewAt(() =>
          (type as unknown) === "from"
            ? { left: 24, top: 284, right: 72, bottom: 332 }
            : { left: 24, top: 160, right: 360, bottom: 496 },
        ),
    });
  });
});
afterEach(async () => {
  await act(async () => {
    tree.unmount();
    for (const key of flights.get().keys()) endFlight(key);
  });
  mock.timers.reset();
});

test("four covers leave once they show, and the page keeps the small ones until its own load", async () => {
  await draw(FOUR);
  const key = (await tap())!;
  await draw(FOUR, key);
  assert.equal(mosaics(false).length, 5, "one per cover on its way, and the page's");
  assert.equal(mosaics(true).length, 1, "the tap loads only the page's own");
  await loaded(false);
  assert.equal(source.coverAway, true);
  await pass(700);
  assert.equal(flights.get().get(key)?.stage, "resting");
  assert.equal(mosaics(false).length, 1, "still the row's, grown");
  await loaded(true);
  assert.equal(mosaics(false).length, 0);
});

test("Back takes the cover home to its row", async () => {
  await draw(FOUR);
  const key = (await tap())!;
  await draw(FOUR, key);
  await loaded(false);
  await pass(300);
  await draw(FOUR);
  assert.equal(source.coverAway, true);
  await pass(310);
  assert.equal(source.coverAway, false);
});

test("a playlist's own image grows whole, and one without artwork opens as it always did", async () => {
  await draw(["own"]);
  const key = (await tap())!;
  await draw(["own"], key);
  assert.equal(mosaics(false).length, 2, "one on its way, and the page's");
  await act(async () => endFlight(key));
  await draw([]);
  assert.equal(await tap(), undefined);
});
