import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const head = import.meta.resolve("./PlaylistHead.tsx");
const [{ PlaylistHead }, { endFlight, flights, startFlight }] = await loadWithStubs<
  [typeof import("./PlaylistHead.tsx"), typeof import("../motion/flight.ts")]
>([head, import.meta.resolve("../motion/flight.ts")], {
  ...stubImports(
    [head],
    /^(react|react-native|@wave\/core|@\/motion\/(FlightLayer|measureRect))$/,
    {
      "@/catalog/grid": { CELL: "8" },
      "@/catalog/playlistFlight": { PlaylistCover: "'mosaic'", playlistCoverSize: "() => 300" },
      "@/components/textVariants": { CATALOG_SIZE: "12", TITLE1_SIZE: "28" },
      "@/localisation/localisation": {
        useLocalisation: "() => ({ strings: { playlists: {} } })",
      },
      "@/motion/pageFlight": { usePageFlight: "() => 'page'" },
      "@/motion/Crossfade": { Crossfade: "({ children }) => children" },
      "@/motion/rowPage": { TitleEnd: "() => null", CountEnd: "() => null" },
      "@/components/CompactTitle": { CompactTitleMark: "({ children }) => children" },
    },
  ),
  ...flightStubs,
});

test("Back from a playlist scrolled far down brings the cover from where it landed", async (t) => {
  mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => mock.timers.reset());
  Object.assign(phone, { scale: 1, reach: 0 });
  const landed = { left: 24, top: 90, right: 324, bottom: 390 };
  let cover = landed;
  startFlight("page", {
    parts: {
      cover: {
        draw: { shape: "red" },
        from: { at: { left: 24, top: 300, right: 72, bottom: 348 } },
      },
    },
  });
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      createElement(PlaylistHead, {
        model: {
          cover: { kind: "mosaic", paths: ["a"] },
          title: "Mix",
          furniture: null,
          onMenu: null,
          play: null,
        },
      }),
      { createNodeMock: () => viewAt(() => cover) },
    );
  });
  mock.timers.tick(100);
  await act(async () => phone.running.forEach((tick) => tick(1000)));
  cover = { ...landed, top: -5000, bottom: -4700 };
  await act(async () => tree.unmount());
  assert.deepEqual(flights.get().get("page")?.parts["cover"]?.toRect, landed);
  endFlight("page");
});
