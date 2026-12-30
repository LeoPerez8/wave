import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const [{ openedByFlight, startPageFlight, withFlight }, { endFlight, flights }] =
  await loadWithStubs<[typeof import("./pageFlight.ts"), typeof import("./flight.ts")]>(
    [import.meta.resolve("./pageFlight.ts"), import.meta.resolve("./flight.ts")],
    {
      ...flightStubs,
      "expo-router": stubModule("export const useLocalSearchParams = () => ({});"),
    },
  );

const row = { left: 24, top: 480, right: 72, bottom: 528 };
const tap = (place: typeof row | null = row) =>
  startPageFlight(
    "artist:1",
    {
      ms: 600,
      parts: {
        portrait: {
          draw: { image: "file:///a" },
          from: { at: () => (place === null ? null : (viewAt(() => place) as never)) },
        },
      },
    },
    "portrait",
  );
beforeEach(() => {
  phone.scale = 1;
  withFlight("", "artist:1");
  for (const key of flights.get().keys()) endFlight(key);
});

test("the tap's push names the flight once, on its own page only", () => {
  const key = tap()!;
  assert.equal(withFlight("?a=1", "artist:2"), "?a=1");
  assert.equal(withFlight("?a=1", "artist:1"), `?a=1&flight=${encodeURIComponent(key)}`);
  assert.equal(withFlight("", "artist:1"), "");
});

test("a page opened with nothing to fly opens as it always does", () => {
  assert.equal(tap(null), undefined);
  assert.equal(withFlight("", "artist:1"), "");
  assert.equal(withFlight("", "artist:9"), "");
});

test("with Remove animations nothing flies and the push stays plain", () => {
  phone.scale = 0;
  tap();
  assert.equal(withFlight("", "artist:1"), "");
  assert.equal(
    [...flights.get().values()].some(({ stage }) => stage === "waiting"),
    false,
  );
});

test("a stack hears of a flight to its page, or to the first page of the stack it holds", () => {
  assert.equal(openedByFlight({}), false);
  assert.equal(openedByFlight({ params: { id: "1" } }), false);
  assert.equal(openedByFlight({ params: { id: "1", flight: "page:1" } }), true);
  assert.equal(
    openedByFlight({ params: { screen: "artist/[id]", params: { flight: "page:1" } } }),
    true,
  );
});
