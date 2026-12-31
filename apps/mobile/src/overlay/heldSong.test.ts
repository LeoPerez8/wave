import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  createElement,
  Fragment,
  useLayoutEffect,
  type ComponentProps,
  type ComponentType,
} from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import type { FlightPlan } from "../motion/flight.ts";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const store = JSON.stringify(import.meta.resolve("@wave/client/externalStore"));
interface Phone {
  /** The one flight, by its stage; undefined while none is known. */
  fly: (flight: { stage: string; away?: string[] } | undefined) => void;
  plan?: FlightPlan | undefined;
  returned: number;
  ended: number;
}
const phone = { returned: 0, ended: 0 } as Phone;
Object.assign(globalThis, { __held: phone });

const [{ HeldPart }, held, overlay, { runPressedAt }] = await loadWithStubs<
  [
    typeof import("./HeldPart.tsx"),
    typeof import("./heldSong.ts"),
    typeof import("./overlay.ts"),
    typeof import("../motion/pressedRect.ts"),
  ]
>(
  [
    import.meta.resolve("./HeldPart.tsx"),
    import.meta.resolve("./heldSong.ts"),
    import.meta.resolve("./overlay.ts"),
    import.meta.resolve("../motion/pressedRect.ts"),
  ],
  {
    ...nativeStubs(),
    "@/motion/flight": stubModule(`
      import { makeExternalStore } from ${store};
      const phone = globalThis.__held;
      export const flights = makeExternalStore(new Map());
      phone.fly = flight => flights.set(new Map(flight && [["held-song", flight]]));
      export const startFlight = (key, plan) => { phone.plan = plan; phone.fly({ stage: "waiting" }); };
      export const returnFlight = () => { phone.returned++; return true; };
      export const endFlight = () => { phone.ended++; phone.fly(undefined); };
      export const endLook = (flight, part, end) =>
        end === "from" && flight?.away?.includes(part) ? "away" : "here";
    `),
    "@/motion/FlightLayer": stubModule("export const FlightEnd = ({ children }) => children;"),
    "@/theme/useThemeColor": stubModule('export const useThemeColor = () => "#999";'),
  },
);
/** `HeldPart`, its children passed as `createElement` takes them. */
const Part = HeldPart as ComponentType<Omit<ComponentProps<typeof HeldPart>, "children">>;
const { holdSong, restingInSheet, useHeldAway } = held;

const place = { at: () => null };
const follows: boolean[] = [];
/** Holds a row for its menu and gives the card's id. */
const hold = (song: Partial<Parameters<typeof holdSong>[0]> = {}, key = 7): number => {
  runPressedAt(
    { left: 0, top: 0, right: 1, bottom: 1 },
    () => {
      holdSong({
        cover: "cover.jpg",
        title: "Song",
        line: "Artist — Album",
        from: { cover: place, title: place, line: place },
        follow: (following) => void follows.push(following),
        ...song,
      });
      overlay.openOverlay({ label: "Menu", sheet: true, render: () => null });
    },
    { key },
  );
  return overlay.cardsSoFar();
};

const trees: ReactTestRenderer[] = [];
/** A menu's head in card [id]; the words that show in it. */
const head = (id: number, title = "Song", line = "Artist") => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      createElement(
        overlay.OverlayId,
        { value: id },
        createElement(
          Fragment,
          null,
          createElement(Part, { part: "cover" }, "cover"),
          createElement(Part, { part: "title", text: title }, "title"),
          createElement(Part, { part: "line", text: line }, "line"),
        ),
      ),
    );
  });
  trees.push(tree);
  return () =>
    (tree.toJSON() as unknown as (string | { props: { style: object }; children: string[] })[])
      .filter(
        (node) =>
          typeof node === "string" ||
          !("opacity" in node.props.style && node.props.style.opacity === 0),
      )
      .map((node) => (typeof node === "string" ? node : node.children[0]));
};

afterEach(() => {
  act(() => {
    for (const tree of trees.splice(0)) tree.unmount();
    phone.fly(undefined);
    for (const { id } of overlay.hostCards().entries) overlay.removeOverlay(id);
  });
  Object.assign(phone, { returned: 0, ended: 0, plan: undefined });
  follows.length = 0;
});

test("a held song leaves its row for the menu's head, which waits empty for it", () => {
  const shown = head(hold());
  assert.deepEqual(shown(), [], "nothing shows twice as the sheet rises");
  const { parts } = phone.plan!;
  assert.deepEqual(parts["cover"]!.draw, { image: "cover.jpg" });
  assert.equal((parts["line"]!.draw as { text: string }).text, "Artist", "as the head says it");
  act(() => phone.fly({ stage: "flying", away: ["cover", "title", "line"] }));
  assert.equal(held.heldAway.get(), "cover title line", "the row leaves their place");
  assert.deepEqual(shown(), ["cover", "title", "line"]);
  act(() => phone.fly({ stage: "resting" }));
  assert.equal(held.heldAway.get(), "");
});

test("a menu put away gives the song back; an entry of it doesn't, and either ends the row's part", () => {
  const card = (close: (id: number) => void) => {
    const id = hold();
    head(id);
    act(() => phone.fly({ stage: "resting" }));
    act(() => close(id));
    const did = [phone.returned, phone.ended];
    act(() => phone.fly(undefined));
    assert.deepEqual([follows.at(0), follows.at(-1)], [true, false]);
    return did;
  };
  assert.deepEqual(
    card(() => void overlay.dismissTopOverlay()),
    [1, 0],
  );
  Object.assign(phone, { returned: 0, ended: 0 });
  assert.deepEqual(card(overlay.closeOverlay), [0, 1]);
});

test("only what the row shows too comes from it", () => {
  const shown = head(hold({ cover: undefined, title: "Other" }), "Song", "Someone");
  assert.deepEqual(shown(), ["cover", "title", "line"]);
  assert.equal(phone.plan, undefined);
});

test("a card opened over the menu, or by another press, has no held song", () => {
  const id = hold();
  head(id);
  act(() => phone.fly({ stage: "resting" }));

  assert.equal(held.heldFor({ id: id + 1, key: 7 }, "cover"), null);
  assert.equal(held.heldFor({ id, key: 8 }, "cover"), null);
});

test("a head shows by itself when nothing flew", () => {
  const shown = head(hold());
  act(() => phone.fly(undefined));
  assert.deepEqual(shown(), ["cover", "title", "line"]);
  assert.deepEqual(follows, [true, false]);
});

test("only the held row follows what is away", () => {
  const renders: string[] = [];
  function Row({ name, following }: { name: "held" | "other"; following: boolean }) {
    const away = useHeldAway(following);
    useLayoutEffect(() => {
      renders.push(name);
    });
    return away;
  }
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      createElement(
        Fragment,
        null,
        createElement(Row, { name: "held", following: true }),
        createElement(Row, { name: "other", following: false }),
      ),
    );
  });
  trees.push(tree);
  act(() => held.heldAway.set("cover"));
  assert.deepEqual(renders, ["held", "other", "held"]);
  act(() => held.heldAway.set(""));
});

test("a part of a sheet lands where the sheet will stand, or leaves from where a drag left it", () => {
  const part = { left: 24, top: 780, right: 68, bottom: 824 };
  const rising = { left: 0, top: 756, right: 400, bottom: 1156 };
  const veil = { left: 0, top: 0, right: 400, bottom: 800 };
  assert.deepEqual(restingInSheet(part, rising, veil, 0), { ...part, top: 424, bottom: 468 });
  assert.deepEqual(restingInSheet(part, rising, veil, 100), { ...part, top: 524, bottom: 568 });
  assert.equal(restingInSheet(part, undefined, veil, 0), undefined);
});
