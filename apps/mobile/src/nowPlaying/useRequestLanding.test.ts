import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement, Fragment, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import type { PartyOn } from "../party/party.ts";
import { drawnStyle, flightStubs, phone } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ useRequestLanding }, { FlightLayer }, { requestShows }] = await loadWithStubs<
  [
    typeof import("./useRequestLanding.tsx"),
    typeof import("../motion/FlightLayer.tsx"),
    typeof import("../party/acceptedRequest.ts"),
  ]
>(
  [
    import.meta.resolve("./useRequestLanding.tsx"),
    import.meta.resolve("../motion/FlightLayer.tsx"),
    import.meta.resolve("../party/acceptedRequest.ts"),
  ],
  {
    ...flightStubs,
    "@/party/RequestFace": stubModule(`export const RequestFace = "request";`),
  },
);

const ROW = { left: 16, top: 150, right: 368, bottom: 210 };
const waiting = [{ id: "r1", trackId: "t9" }];
const party = (state: object) =>
  ({ address: "party", waiting: [], approved: new Map(), ...state }) as unknown as PartyOn;
const ASKED = party({ waiting });
const ACCEPTED = party({ approved: new Map([["9", { requestId: "r1" }]]) });
const OLD = [{ key: "1", trackId: "t1" }];
const NEW = [...OLD, { key: "9", trackId: "t9", party: true as const }];

let tree: ReactTestRenderer | undefined;
let queue: ReturnType<typeof useRequestLanding>;
const Queue = (props: { party: PartyOn; entries: typeof NEW | typeof OLD; active?: boolean }) => {
  const found = useRequestLanding({
    active: true,
    ...props,
    places: () => ({
      top: 100,
      bottom: 700,
      scroll: 0,
      start: 0,
      bar: 48,
      rowHeight: 60,
      added: null,
      status: 0,
    }),
    drawRow: (key) => createElement("song" as never, { key }),
  });
  useLayoutEffect(() => {
    queue = found;
  });
  return null;
};
const show = (props: Parameters<typeof Queue>[0]) =>
  act(async () => {
    const page = createElement(
      Fragment,
      null,
      createElement(FlightLayer),
      createElement(Queue, props),
    );
    if (tree) tree.update(page);
    else tree = create(page);
  });
const wait = (ms: number) =>
  act(async () => {
    mock.timers.tick(ms);
    for (const step of Array.from(phone.running.values())) step(ms);
  });
const copies = () => tree!.root.findAll((node) => (node.type as unknown) === "song");
/** Where the copy is drawn, by its middle, and how much of it shows. */
const copy = () => {
  const box = tree!.root
    .findAll((node) => (node.type as unknown) === "view")
    .map((node) => drawnStyle(node.props.style))
    .find((style) => Array.isArray(style["transform"]))!;
  const [, down] = box["transform"] as [object, { translateY: number }];
  return { top: Math.round(down.translateY), opacity: box["opacity"] };
};
const landing = () => [...queue.landing];

let gone: () => void;
beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout"] });
  phone.scale = 1;
  gone = requestShows("r1", () => ROW);
});
afterEach(async () => {
  gone();
  await act(async () => tree?.unmount());
  tree = undefined;
  phone.running.clear();
  mock.timers.reset();
});

test("an accepted request goes down to its song's row, which stays blank until it lands", async () => {
  await show({ party: ASKED, entries: OLD });
  await show({ party: ASKED, entries: NEW });
  assert.deepEqual(landing(), ["9"], "its row doesn't show ahead of it");
  await show({ party: ACCEPTED, entries: NEW });
  assert.equal(copies().length, 1);
  assert.equal(copy().top, 150, "it leaves from the request");
  assert.deepEqual(landing(), ["9"]);
  await wait(700);
  assert.deepEqual(copy(), { top: 208, opacity: 1 }, "it settles on the song's place");
  await wait(60);
  assert.equal(copies().length, 0);
  assert.deepEqual(landing(), []);
});

test("a song that moves meanwhile is followed to its new place", async () => {
  await show({ party: ASKED, entries: NEW });
  await show({ party: ACCEPTED, entries: NEW });
  await wait(380);
  await show({ party: ACCEPTED, entries: NEW.slice(1) });
  await wait(300);
  await wait(60);
  assert.ok(Math.abs(copy().top - 148) < 5, "one row up from where it was heading");
});

test("scrolling the list or leaving the Queue shows the row at once", async () => {
  await show({ party: ASKED, entries: NEW });
  await show({ party: ACCEPTED, entries: NEW });
  await wait(200);
  await act(async () => queue.end());
  assert.deepEqual(landing(), []);
  assert.equal(copies().length, 0);
});

test("out of sight and with Remove animations the song is simply there", async () => {
  await show({ party: ASKED, entries: NEW, active: false });
  await show({ party: ACCEPTED, entries: NEW, active: false });
  assert.deepEqual(landing(), []);
  assert.equal(copies().length, 0);

  phone.scale = 0;
  gone = requestShows("r1", () => ROW);
  await show({ party: ASKED, entries: NEW });
  await show({ party: ACCEPTED, entries: NEW });
  assert.deepEqual(landing(), []);
  assert.equal(copies().length, 0);
});
