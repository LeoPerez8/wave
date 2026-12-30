import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement, Fragment, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, artistFlightTest: { photo: "" } });
const at = (path: string) => import.meta.resolve(path);
const [{ useArtistSource }, { flights, endFlight }, { FlightEnd, FlightLayer }, { withFlight }] =
  await loadWithStubs<
    [
      typeof import("./artistFlight.tsx"),
      typeof import("../motion/flight.ts"),
      typeof import("../motion/FlightLayer.tsx"),
      typeof import("../motion/pageFlight.ts"),
    ]
  >(
    [
      at("./artistFlight.tsx"),
      at("../motion/flight.ts"),
      at("../motion/FlightLayer.tsx"),
      at("../motion/pageFlight.ts"),
    ],
    {
      ...flightStubs,
      "react-native": stubModule(`
        export * from ${JSON.stringify((flightStubs as Record<string, string>)["react-native"])};
        export const PixelRatio = { getPixelSizeForLayoutSize: size => size * 3 };`),
      "expo-router": stubModule("export const useLocalSearchParams = () => ({});"),
      "@/library/artistPhotos": stubModule(
        "export const artistPhotoNow = () => (({ photo }) => photo === '' ? null : { path: photo, thumbPath: photo })(globalThis.artistFlightTest);",
      ),
      "@/localisation/localisation": stubModule(
        `export const useLocalisation = () => ({ language: "en" });`,
      ),
      "@/motion/PartingRows": stubModule("export const usePartRows = () => () => {};"),
    },
  );
const photo = (uri: string) =>
  Object.assign((globalThis as never as Record<string, object>)["artistFlightTest"]!, {
    photo: uri,
  });

let source: ReturnType<typeof useArtistSource>;
function Row({ id }: { id: number }) {
  const now = useArtistSource({ name: "Ana" } as never, id, { radius: 24, size: 15 });
  const { portrait, label } = now;
  useLayoutEffect(() => {
    source = now;
  });
  return createElement(
    Fragment,
    null,
    createElement("from" as never, { ref: portrait } as never),
    createElement("from" as never, { ref: label } as never),
  );
}
const page = (key: string) =>
  createElement(
    Fragment,
    null,
    createElement(FlightEnd, { flight: key, part: "portrait" }, "photo"),
    createElement(FlightEnd, { flight: key, part: "name" }, "name"),
  );
let tree: ReactTestRenderer;
const screen = (id: number, key?: string) =>
  createElement(
    Fragment,
    null,
    createElement(FlightLayer),
    createElement(Row, { id }),
    key === undefined ? null : page(key),
  );
const draw = (id: number, key?: string) => act(async () => tree.update(screen(id, key)));
const pass = (ms: number) =>
  act(async () => {
    Array.from(phone.running.values()).forEach((tick) => tick(ms));
  });
const decoded = () =>
  act(async () => {
    for (const image of tree.root.findAll((node) => (node.type as unknown) === "image"))
      image.props.onLoad?.();
  });
/** Taps the row, and gives the flight its page's push names. */
const tap = async () => {
  await act(async () => source.fly());
  return new URLSearchParams(withFlight("", "artist:1")).get("flight") ?? undefined;
};

beforeEach(async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  Object.assign(phone, { scale: 1, reach: 0 });
  phone.running.clear();
  photo("/photos/ana.jpg");
  await act(async () => {
    tree = create(screen(1), {
      createNodeMock: ({ type }) =>
        viewAt(() =>
          (type as unknown) === "from"
            ? { left: 24, top: 480, right: 72, bottom: 528 }
            : { left: 0, top: 0, right: 384, bottom: 384 },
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

test("the portrait leaves its row, lands on the page, and is back in its row after Back", async () => {
  const key = (await tap())!;
  await draw(1, key);
  await decoded();
  await pass(300);
  assert.equal(source.portraitAway, true);
  assert.equal(source.labelAway, true);
  await pass(5000);
  assert.equal(flights.get().get(key)?.stage, "resting");
  await draw(1);
  await decoded();
  await pass(300);
  assert.equal(source.portraitAway, true, "still on its way home");
  await pass(5000);
  assert.equal(source.portraitAway, false);
  assert.equal(flights.get().size, 0);
});

test("Back halfway turns it round, and it's home in the time it took", async () => {
  const key = (await tap())!;
  await draw(1, key);
  await decoded();
  await pass(150);
  await draw(1);
  assert.equal(source.portraitAway, true);
  await pass(200);
  assert.equal(source.portraitAway, false);
});

test("a row recycled to another artist shows its own portrait", async () => {
  const key = (await tap())!;
  await draw(1, key);
  await decoded();
  await pass(100);
  await draw(2, key);
  assert.equal(source.portraitAway, false);
});

test("without a photo on the phone, or with Remove animations, the page just opens", async () => {
  photo("");
  assert.equal(await tap(), undefined);
  photo("/photos/ana.jpg");
  phone.scale = 0;
  assert.equal(await tap(), undefined);
  assert.equal(source.portraitAway, false);
});
