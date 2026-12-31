import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement, Fragment, useLayoutEffect, type ReactNode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { placeGeniusReferents, type GeniusReferent } from "@wave/core";

import { drawnStyle, flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
/** The card open: what it was asked to show, and what tells its content it closes. */
const card: {
  request?: { flight?: string; render: (close: () => void) => ReactNode } | undefined;
  close: () => void;
} = { close: () => {} };
Object.assign(globalThis, { __verseCard: card });

const [{ useVerseNotes }, { FlightLayer }] = await loadWithStubs<
  [typeof import("./verseNote.tsx"), typeof import("../motion/FlightLayer.tsx")]
>([import.meta.resolve("./verseNote.tsx"), import.meta.resolve("../motion/FlightLayer.tsx")], {
  ...flightStubs,
  "@/overlay/overlay": stubModule(`
    import { createContext } from ${react};
    export const OverlayId = createContext(1);
    export const OverlayPlace = createContext((node) => {
      let rect;
      node?.measureInWindow((left, top, width, height) => {
        rect = { left, top, right: left + width, bottom: top + height };
      });
      return rect;
    });
    export const openOverlay = (request) => { globalThis.__verseCard.request = request; };
    export const whenOverlayCloses = (_id, run) => { globalThis.__verseCard.close = run; return () => {}; };
  `),
  "./GeniusAnnotations": stubModule(`
    export const annotationLabel = () => "note";
    export const AnnotationCard = ({ title }) => title;
  `),
});

const LINES = ["Lanterns on the river", "carry me home tonight", "Salt wind and slow bells"];
const note = (id: number, fragment: string): GeniusReferent => ({
  id,
  fragment,
  annotations: [{ text: "Why.", authors: [], state: "accepted" }],
});
const ANNOTATIONS = placeGeniusReferents(LINES, [
  note(1, LINES.slice(0, 2).join("\n")),
  note(2, "Salt wind"),
]);

/** Each line is 60 tall from 200 down, less what has scrolled; the second wraps onto two rows. */
let scrolled = 0;
const viewport = { current: viewAt(() => ({ left: 16, top: 100, right: 368, bottom: 700 })) };
let notes: ReturnType<typeof useVerseNotes>;
function Lyrics({ lyrics }: { lyrics: object }) {
  const found = useVerseNotes({ lyrics, annotations: ANNOTATIONS, viewport, size: () => 22 });
  useLayoutEffect(() => {
    notes = found;
  });
  useLayoutEffect(() => {
    LINES.forEach((text, line) => {
      const top = () => 200 + line * 60 - scrolled;
      found.source.view(
        line,
        viewAt(() => ({ left: 16, top: top(), right: 368, bottom: top() + 56 })) as never,
      );
      const rows = line === 1 ? ["carry me", "home tonight"] : [text];
      found.source.rows(line, {
        nativeEvent: {
          lines: rows.map((row, at) => ({
            text: `${row} `,
            x: 0,
            y: at * 28,
            width: 200,
            height: 28,
          })),
        },
      } as never);
    });
  }, [found.source]);
  return null;
}

let tree: ReactTestRenderer | undefined;
const show = (lyrics: object = LINES) =>
  act(async () => {
    const all = createElement(
      Fragment,
      null,
      createElement(FlightLayer),
      createElement(Lyrics, { lyrics }),
      card.request?.render(() => {}),
    );
    if (tree) tree.update(all);
    else
      tree = create(all, {
        createNodeMock: () => viewAt(() => ({ left: 48, top: 300, right: 300, bottom: 320 })),
      });
  });
const hold = async (line: number) => {
  await act(async () => notes.hold(line));
  await show();
};
const wait = (ms: number) =>
  act(async () => {
    mock.timers.tick(ms);
    for (const step of Array.from(phone.running.values())) step(ms);
  });
/** The copies of words in the air, by where their middle is. */
const copies = (): [string, number][] =>
  tree!.root
    .findAll((node) => (node.type as unknown) === "view")
    .flatMap((node) => {
      const style = drawnStyle(node.props.style);
      if (!Array.isArray(style["transform"])) return [];
      const [words] = node.findAll((each) => (each.type as unknown) === "text");
      if (words === undefined) return [];
      const [, down] = style["transform"] as [object, { translateY: number }];
      const middle = down.translateY + Number(style["height"]) / 2;
      return [[String(words.props.children), Math.round(middle)] as [string, number]];
    });

beforeEach(async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  phone.scale = 1;
  scrolled = 0;
  await show();
});
afterEach(async () => {
  await act(async () => card.close());
  await wait(1000);
  await act(async () => tree?.unmount());
  tree = undefined;
  card.request = undefined;
  card.close = () => {};
  phone.running.clear();
  mock.timers.reset();
});

test("a held line and the others of its note leave row by row for the card's title", async () => {
  await hold(1);
  assert.deepEqual(copies(), [
    [LINES[0], 214],
    ["carry me", 274],
    ["home tonight", 302],
  ]);
  assert.equal(card.request?.flight, "verse-note", "the card opens around them");
  assert.deepEqual([...notes.away], [0, 1]);
  await wait(620);
  assert.deepEqual(copies(), []);
  assert.deepEqual([...notes.away], [0, 1], "their gap waits for them");
});

test("closing sends them to where the lyrics have them by then", async () => {
  await hold(2);
  await wait(620);
  scrolled = 90;
  await act(async () => card.close());
  await wait(619);
  assert.ok(Math.abs(copies()[0]![1] - (334 - 90)) <= 1);
  await wait(10);
  assert.equal(notes.away.size, 0);
});

test("closing halfway turns them round, and a line out of sight is simply there", async () => {
  await hold(2);
  await wait(300);
  await act(async () => card.close());
  await wait(400);
  assert.deepEqual(copies(), []);
  assert.equal(notes.away.size, 0);

  await hold(2);
  await wait(620);
  scrolled = 400;
  await act(async () => card.close());
  assert.deepEqual(copies(), []);
  assert.equal(notes.away.size, 0);
});

test("another song's lyrics take nothing back", async () => {
  await hold(2);
  await wait(620);
  await show([...LINES]);
  assert.equal(notes.away.size, 0);
  await act(async () => card.close());
  assert.deepEqual(copies(), []);
});

test("with Remove animations the card just opens, and no line leaves", async () => {
  phone.scale = 0;
  await hold(2);
  assert.ok(card.request);
  assert.equal(card.request.flight, undefined);
  assert.equal(notes.away.size, 0);
});
