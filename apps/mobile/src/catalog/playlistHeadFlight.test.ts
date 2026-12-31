import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const head = import.meta.resolve("./PlaylistHead.tsx");
const [{ PlaylistHead }, { flights, startFlight }] = await loadWithStubs<
  [typeof import("./PlaylistHead.tsx"), typeof import("../motion/flight.ts")]
>([head, import.meta.resolve("../motion/flight.ts")], {
  ...stubImports(
    [head],
    /^(react|react-native|@wave\/core|@\/motion\/(FlightLayer|measureRect))$/,
    {
      "@/catalog/grid": { CELL: "8" },
      "@/catalog/playlistFlight": { PlaylistCover: "'mosaic'", playlistCoverSize: "() => 300" },
      "@/localisation/localisation": {
        useLocalisation: "() => ({ strings: { playlists: {} } })",
      },
      "@/motion/pageFlight": { usePageFlight: "() => 'page'" },
      "@/motion/Crossfade": { Crossfade: "({ children }) => children" },
      "@/components/CompactTitle": { CompactTitleMark: "({ children }) => children" },
    },
  ),
  ...flightStubs,
});

test("Back from a playlist scrolled far down closes it with nothing flying", async (t) => {
  mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => mock.timers.reset());
  Object.assign(phone, { scale: 1, reach: 0 });
  const landed = { left: 24, top: 90, right: 324, bottom: 390 };
  let cover = landed;
  startFlight("page", {
    lead: "cover",
    opensPage: true,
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
  mock.timers.tick(1);
  await act(async () => phone.running.forEach((tick) => tick(1000)));
  assert.equal(flights.get().get("page")?.stage, "resting");
  cover = { ...landed, top: -5000, bottom: -4700 };
  await act(async () => tree.unmount());
  assert.equal(flights.get().get("page"), undefined);
});
