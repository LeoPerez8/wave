import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement, Fragment, useLayoutEffect } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import { drawnStyle, flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// A genre's row becomes its page: the name its title, the count its count line, the bar the line
// under Find. Back takes them home, and a row that shows another genre by then keeps its own.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const at = (path: string) => import.meta.resolve(path);
const [genre, { flights, endFlight }, { FlightLayer }, { withFlight }, { CountEnd, TitleEnd }] =
  await loadWithStubs<
    [
      typeof import("./genreFlight.tsx"),
      typeof import("../motion/flight.ts"),
      typeof import("../motion/FlightLayer.tsx"),
      typeof import("../motion/pageFlight.ts"),
      typeof import("../motion/rowPage.tsx"),
    ]
  >(
    [
      at("./genreFlight.tsx"),
      at("../motion/flight.ts"),
      at("../motion/FlightLayer.tsx"),
      at("../motion/pageFlight.ts"),
      at("../motion/rowPage.tsx"),
    ],
    {
      ...flightStubs,
      "expo-router": stubModule(
        "export const useLocalSearchParams = () => ({ flight: globalThis.__pageFlight });",
      ),
      "@/theme/useThemeColor": stubModule(
        "export const useThemeColor = (token) => (Array.isArray(token) ? token.map(() => '#eee') : '#eee');",
      ),
      "./grid": stubModule("export const CELL = 8, grid = { margin: 24 };"),
    },
  );

let source: ReturnType<typeof genre.useGenreSource>;
function Row({ id }: { id: number | undefined }) {
  const now = genre.useGenreSource(id, "Bossa Nova", "12");
  const { title, figure, bar } = now;
  useLayoutEffect(() => {
    source = now;
  });
  const part = (ref: unknown) => createElement("from" as never, { ref } as never);
  return createElement(Fragment, null, part(title), part(figure), part(bar));
}
const page = (flight: string) => {
  Object.assign(globalThis, { __pageFlight: flight });
  return createElement(
    Fragment,
    null,
    createElement(TitleEnd, { title: "Bossa Nova", size: 26 } as never, "Bossa Nova"),
    createElement(
      genre.GenrePageBody,
      { lineAbove: 8 } as never,
      createElement(CountEnd, { line: "12 songs", size: 12 } as never, "12 songs"),
    ),
  );
};
let tree: ReactTestRenderer;
const screen = (id: number | undefined, flight?: string) =>
  createElement(
    Fragment,
    null,
    createElement(FlightLayer),
    createElement(Row, { id }),
    flight === undefined ? null : page(flight),
  );
const draw = (id: number | undefined, flight?: string) =>
  act(async () => tree.update(screen(id, flight)));
const pass = (ms: number) =>
  act(async () => {
    Array.from(phone.running.values()).forEach((tick) => tick(ms));
  });
const tap = async () => {
  await act(async () => source.fly());
  return new URLSearchParams(withFlight("", "genre:1")).get("flight") ?? undefined;
};
const away = () => [source.nameAway, source.countAway, source.barAway];
/** How much of the page shows, and of the word after its count. */
const arrived = () =>
  tree.root
    .findAll(
      (node: ReactTestInstance) =>
        (node.type as unknown) === "view" &&
        Array.isArray(node.props.style) &&
        node.props.style.length === 2 &&
        node.props.style[1]?.live !== undefined &&
        "opacity" in drawnStyle(node.props.style),
    )
    .map(({ props }) => drawnStyle(props.style)["opacity"]);

beforeEach(async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  Object.assign(phone, { scale: 1, reach: 0 });
  phone.running.clear();
  await act(async () => {
    tree = create(screen(1), {
      createNodeMock: ({ type }) =>
        viewAt(() =>
          (type as unknown) === "from"
            ? { left: 24, top: 480, right: 120, bottom: 500 }
            : { left: 72, top: 40, right: 300, bottom: 60 },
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

test("a genre's name, count and bar leave its row for its page, and come back after Back", async () => {
  const key = (await tap())!;
  await draw(1, key);
  assert.deepEqual(away(), [true, true, true]);
  assert.deepEqual(arrived(), [0, 0], "the page waits for them");
  await pass(280);
  const [word, body] = arrived() as [number, number];
  assert.ok(Math.max(word, body) > 0 && Math.min(word, body) === 0, "its songs before the word");
  await pass(400);
  assert.deepEqual(arrived(), [1, 1]);
  assert.equal(flights.get().get(key)?.stage, "resting");
  await draw(1);
  assert.deepEqual(away(), [true, true, true]);
  await pass(600);
  assert.deepEqual(away(), [false, false, false]);
});

test("Back halfway turns them round where they are", async () => {
  const key = (await tap())!;
  await draw(1, key);
  await pass(140);
  await draw(1);
  assert.deepEqual(away(), [true, true, true]);
  await pass(150);
  assert.deepEqual(away(), [false, false, false]);
});

test("a row showing another genre by then keeps its own name", async () => {
  const key = (await tap())!;
  await draw(1, key);
  await pass(600);
  await draw(2);
  assert.deepEqual(away(), [false, false, false]);
  assert.equal(flights.get().size, 0, "nothing flies to a row that isn't there");
});

test("while selecting, and with Remove animations, nothing flies", async () => {
  await draw(undefined);
  assert.equal(await tap(), undefined);
  await draw(1);
  phone.scale = 0;
  assert.equal(await tap(), undefined);
  assert.deepEqual(away(), [false, false, false]);
});
