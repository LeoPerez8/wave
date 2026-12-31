import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement, Fragment, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// A row that opens a page with its own name: the name becomes the title and the number goes to the
// count line. A page that says something else is left alone.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const at = (path: string) => import.meta.resolve(path);
const pushed: string[] = [];
Object.assign(globalThis, { __pushed: pushed });
const [{ CountEnd, PageBody, TitleEnd, useRowPage }, { pushPage }, { flights, endFlight }, layer] =
  await loadWithStubs<
    [
      typeof import("./rowPage.tsx"),
      typeof import("./pushPage.ts"),
      typeof import("./flight.ts"),
      typeof import("./FlightLayer.tsx"),
    ]
  >([at("./rowPage.tsx"), at("./pushPage.ts"), at("./flight.ts"), at("./FlightLayer.tsx")], {
    ...flightStubs,
    "expo-router": stubModule(
      "export const useLocalSearchParams = () => ({ flight: globalThis.__pageFlight });",
    ),
    "@/lib/timingRouter": stubModule(
      "export const router = { push: path => globalThis.__pushed.push(path) };",
    ),
  });

let source: ReturnType<typeof useRowPage>;
function Row({ opens }: { opens: string | undefined }) {
  const now = useRowPage(opens, {
    name: { text: "Songs", size: 20 },
    count: { text: "2,745", size: 15 },
  });
  const { title, figure } = now;
  useLayoutEffect(() => {
    source = now;
  });
  const part = (ref: unknown) => createElement("from" as never, { ref } as never);
  return createElement(Fragment, null, part(title), part(figure));
}
interface Page {
  readonly title: string;
  readonly line: string;
  readonly oneLine?: boolean;
}
/** Where the page's title and count are. */
const LANDED = { left: 60, top: 40, right: 300, bottom: 60 };
let head = LANDED;
const SONGS: Page = { title: "Songs", line: "2,745 songs" };
let tree: ReactTestRenderer;
const draw = (opens: string | undefined, page?: Page) =>
  act(async () =>
    tree.update(
      createElement(
        Fragment,
        null,
        createElement(layer.FlightLayer),
        createElement(Row, { opens }),
        page &&
          createElement(
            Fragment,
            null,
            createElement(
              TitleEnd,
              { title: page.title, size: 26, oneLine: page.oneLine } as never,
              page.title,
            ),
            createElement(
              PageBody,
              null as never,
              createElement(CountEnd, { line: page.line, size: 12 } as never, page.line),
            ),
          ),
      ),
    ),
  );
const pass = (ms: number) =>
  act(async () => {
    Array.from(phone.running.values()).forEach((tick) => tick(ms));
  });
/** Taps the row: what is pushed, and the flight it names. */
const tap = async () => {
  await act(async () => {
    source.fly();
    pushPage("/library/songs");
  });
  const path = pushed.pop()!;
  const flight = new URL(path, "wave://app").searchParams.get("flight") ?? "";
  Object.assign(globalThis, { __pageFlight: flight });
  return flight;
};
const away = () => [source.nameAway, source.countAway];

beforeEach(async () => {
  head = LANDED;
  mock.timers.enable({ apis: ["setTimeout"] });
  Object.assign(phone, { scale: 1, reach: 0 });
  phone.running.clear();
  await act(async () => {
    tree = create(createElement(Fragment), {
      createNodeMock: ({ type }) =>
        viewAt(() =>
          (type as unknown) === "from" ? { left: 58, top: 272, right: 132, bottom: 298 } : head,
        ),
    });
  });
  await draw("/library/songs");
});
afterEach(async () => {
  await act(async () => {
    tree.unmount();
    for (const key of flights.get().keys()) endFlight(key);
  });
  mock.timers.reset();
});

test("the name and the number leave the row for the page, and come home after Back", async () => {
  const flight = await tap();
  assert.notEqual(flight, "");
  await draw("/library/songs", SONGS);
  assert.deepEqual(away(), [true, true]);
  await pass(600);
  assert.equal(flights.get().get(flight)?.stage, "resting");
  await draw("/library/songs");
  assert.deepEqual(away(), [true, true]);
  await pass(600);
  assert.deepEqual(away(), [false, false]);
});

test("Back halfway turns them round where they are", async () => {
  await tap();
  await draw("/library/songs", SONGS);
  await pass(200);
  await draw("/library/songs");
  await pass(210);
  assert.deepEqual(away(), [false, false], "home in the time it had flown");
});

test("a number that isn't the page's stays in its row while the name goes", async () => {
  await tap();
  await draw("/library/songs", { title: "Songs", line: "2,7451 songs" });
  assert.deepEqual(away(), [true, false]);
});

test("a page with another title waits for nothing", async () => {
  const flight = await tap();
  await draw("/library/songs", { title: "Version History", line: "nothing" });
  assert.equal(flights.get().get(flight), undefined);
  assert.deepEqual(away(), [false, false]);
});

test("a row that opens nothing, and Remove animations, push the page as it is", async () => {
  await draw(undefined);
  assert.equal(await tap(), "");
  await draw("/library/songs");
  phone.scale = 0;
  assert.equal(await tap(), "");
});

test("a title in a box taller than two lines lands when it says it is one, and frees the page when it can't", async () => {
  head = { ...LANDED, bottom: 100 };
  const wrapped = await tap();
  await draw("/library/songs", { title: "Songs", line: "another" });
  assert.equal(flights.get().get(wrapped), undefined, "without waiting for the time limit");
  assert.deepEqual(away(), [false, false]);
  await draw("/library/songs");
  await tap();
  await draw("/library/songs", { title: "Songs", line: "another", oneLine: true });
  assert.deepEqual(away(), [true, false]);
});

test("Back from a page scrolled past its head leaves from where the name landed", async () => {
  const flight = await tap();
  await draw("/library/songs", SONGS);
  await pass(600);
  head = { ...LANDED, top: -4960, bottom: -4940 };
  await draw("/library/songs");
  const { name, count } = flights.get().get(flight)!.parts;
  assert.deepEqual([name!.toRect, count!.toRect], [LANDED, LANDED]);
});

test("a name or a number the page changed stays there, and the row shows its own", async () => {
  await tap();
  await draw("/library/songs", SONGS);
  await pass(600);
  await draw("/library/songs", { ...SONGS, line: "2,746 songs" });
  await draw("/library/songs");
  assert.deepEqual(away(), [true, false], "the number changed");
  await pass(600);
  const flight = await tap();
  await draw("/library/songs", SONGS);
  await pass(600);
  await draw("/library/songs", { title: "Mix", line: "2,746 songs" });
  await draw("/library/songs");
  assert.deepEqual(away(), [false, false]);
  assert.equal(flights.get().get(flight), undefined);
});
