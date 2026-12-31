import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { createElement, Fragment } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [
  {
    flightOf,
    landOnOpenPage,
    openedByFlight,
    opensUnseen,
    startPageFlight,
    usePageFlight,
    withFlight,
  },
  { endFlight, flights },
] = await loadWithStubs<[typeof import("./pageFlight.ts"), typeof import("./flight.ts")]>(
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

test("a tap made while the page before it is still unseen opens nothing, and the next one does", () => {
  const key = tap()!;
  const href = `/library/artist/1${withFlight("", "artist:1")}`;
  assert.equal(opensUnseen(href), false, "its own push");
  assert.equal(opensUnseen("/library/artist/2"), true);
  assert.equal(tap(), undefined);
  assert.equal(flights.get().size, 1);
  endFlight(key);
  assert.equal(opensUnseen("/library/artist/2"), false);
  assert.notEqual(tap(), undefined);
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
});

test("a page that brings its own stack over the tabs arrives as one, on the stack's screen", () => {
  const key = tap()!;
  withFlight("", "artist:1");
  // What expo-router gives the two: the stack's route never says which flight it is.
  const stack = { key: "library:1", name: "library", params: { id: "12" } };
  const page = { key: "artist:1", name: "artist/[id]", params: { id: "12", flight: key } };
  assert.equal(flightOf(stack), key);
  assert.equal(openedByFlight(page), false);
  // A page pushed on that stack later is a flight of its own.
  endFlight(key);
  const next = tap()!;
  withFlight("", "artist:1");
  assert.equal(flightOf(stack), key);
  assert.equal(
    openedByFlight({ key: "artist:2", name: "artist/[id]", params: { flight: next } }),
    true,
  );
  assert.equal(flightOf({ key: "library:2", name: "library" }), next);
  endFlight(next);
  assert.equal(flightOf({ key: "library:3", name: "library" }), undefined);
});

test("a page open already hears of the flight that came to it, and no other page does", async () => {
  const Page = ({ page }: { page: string }) => usePageFlight(page);
  let pages!: ReactTestRenderer;
  await act(async () => {
    pages = create(
      createElement(
        Fragment,
        null,
        createElement(Page, { page: "album:1" }),
        createElement(Page, { page: "album:2" }),
      ),
    );
  });
  const key = tap()!;
  await act(async () => landOnOpenPage("artist:1", "album:1"));
  const [one, two] = pages.root.findAllByType(Page);
  assert.equal(one!.children[0], key);
  assert.notEqual(two!.children[0], key);
  assert.equal(withFlight("", "artist:1"), "", "it isn't also pushed");
});
