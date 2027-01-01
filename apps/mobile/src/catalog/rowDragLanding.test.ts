import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, memo, useLayoutEffect, useState } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { drawnAt, drawnStyle, loadOnPhone, runJS, runUI } from "../perf/dragPhone.ts";

// As a dragged row landed, one frame showed the new order with the rows still moved aside for the
// drag: the order comes by React and the offsets by the UI thread (#3358). Whichever comes first,
// no row may move.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ useRowDrag, useDraggedRow }, { SeatedRow }] = await loadOnPhone<
  [typeof import("./rowDrag.ts"), typeof import("../motion/SeatedRow.tsx")]
>([import.meta.resolve("./rowDrag.ts"), import.meta.resolve("../motion/SeatedRow.tsx")]);

type Drag = ReturnType<typeof useRowDrag>;
interface Order {
  readonly keys: readonly string[];
  /** The index of the row under the heading; 0 for none. */
  readonly headingAt: number;
}
const ROW = 56;
const HEADING = 40;

const mount = async (
  first: Order,
  drop: (order: Order, key: string, to: number, below: boolean) => Order,
) => {
  let drag!: Drag;
  let change!: (next: (order: Order) => Order) => void;
  const renders: string[] = [];
  const held: (number | undefined)[] = [];
  const list = {
    current: {
      getNativeScrollRef: () => null,
      holdItemTransitions: (ms?: number) => void held.push(ms),
    },
  };
  const Row = memo(
    function Row({ id, index, rowDrag }: { id: string; index: number; rowDrag: Drag["rowDrag"] }) {
      renders.push(id);
      const { style, seat } = useDraggedRow(rowDrag, id, index);
      return createElement(SeatedRow, { seat, style, testID: id });
    },
    (before, after) => before.id === after.id,
  );
  const List = () => {
    const [order, setOrder] = useState(first);
    const { keys, headingAt } = order;
    const now = useRowDrag({
      list,
      keys,
      rowHeight: ROW,
      bottomInset: 0,
      lead: 0,
      scrollFloor: 0,
      initialScroll: 0,
      counter: "test",
      headingAt,
      headingHeight: HEADING,
      onDrop: (key, _from, to, below) => setOrder((was) => drop(was, key, to, below)),
    });
    useLayoutEffect(() => {
      drag = now;
      change = setOrder;
    }, [now]);
    return [
      headingAt > 0 &&
        createElement(
          "cell",
          { key: "heading", top: headingAt * ROW } as object,
          createElement(SeatedRow, {
            seat: now.headingSeat,
            testID: "heading",
            style: {
              animated: () => ({ transform: [{ translateY: now.headingSeat.ui.offset.get() }] }),
            } as object,
          }),
        ),
      ...keys.map((id, index) =>
        createElement(
          "cell",
          {
            key: id,
            top: index * ROW + (headingAt > 0 && index >= headingAt ? HEADING : 0),
          } as object,
          createElement(Row, { id, index, rowDrag: now.rowDrag }),
        ),
      ),
    ];
  };
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(createElement(List));
  });
  runUI();
  /** What React has committed: each view's place, for the UI thread's part to be read with it. */
  const committed = () => {
    const cells = tree.root.findAllByType("cell" as never).map((cell) => {
      const view = cell.findByType("animated" as never);
      return [
        view.props.testID as string,
        cell.props.top as number,
        drawnStyle(view.props.style),
      ] as const;
    });
    return () =>
      Object.fromEntries(
        cells.map(([id, top, style]) => [id, Math.round((top + drawnAt(style)) * 100) / 100]),
      );
  };
  return {
    renders,
    held,
    committed,
    drag: () => drag,
    change: (next: (order: Order) => Order) => act(async () => change(next)),
    settle: async () => {
      await act(runJS);
      runUI();
      await act(runJS);
      runUI();
    },
    lift: (key: string, index: number) => runUI(() => drag.rowDrag.begin(key, index, 0)),
    move: (by: number) => runUI(() => drag.rowDrag.move(by)),
    release: (canceled = false) => runUI(() => drag.rowDrag.drop(canceled)),
    unmount: () => act(async () => tree.unmount()),
  };
};
type List = Awaited<ReturnType<typeof mount>>;

const moveTo = (order: Order, key: string, to: number, below: boolean): Order => {
  const rest = order.keys.filter((each) => each !== key);
  const wasBelow = order.keys.indexOf(key) >= order.headingAt;
  const headingAt =
    order.headingAt === 0 ? 0 : order.headingAt + (wasBelow ? 1 : 0) - (below ? 1 : 0);
  return { keys: [...rest.slice(0, to), key, ...rest.slice(to)], headingAt };
};

/** Where every row of an order stands with nothing dragged. */
const placesOf = ({ keys, headingAt }: Order) => ({
  ...(headingAt > 0 ? { heading: headingAt * ROW } : {}),
  ...Object.fromEntries(
    keys.map((key, index) => [
      key,
      index * ROW + (headingAt > 0 && index >= headingAt ? HEADING : 0),
    ]),
  ),
});

/** Lands the released drag, checking each frame it can show, and gives where the rows stand. */
const land = async (list: List) => {
  const oldCommit = list.committed();
  const before = oldCommit();
  await act(runJS);
  const newCommit = list.committed();
  assert.deepEqual(newCommit(), before, "React's commit came first");
  runUI();
  assert.deepEqual(oldCommit(), before, "the UI thread's part came first");
  assert.deepEqual(newCommit(), before, "both are there");
  await list.settle();
  return newCommit();
};

const five: Order = { keys: ["a", "b", "c", "d", "e"], headingAt: 0 };
const headed: Order = { keys: ["a", "b", "c", "d", "e"], headingAt: 2 };

for (const [name, order, key, index, by, landed] of [
  ["down", five, "b", 1, 2 * ROW, { keys: ["a", "c", "d", "b", "e"], headingAt: 0 }],
  ["up", five, "e", 4, -4 * ROW, { keys: ["e", "a", "b", "c", "d"], headingAt: 0 }],
  [
    "down over the heading",
    headed,
    "a",
    0,
    3 * ROW + HEADING,
    { keys: ["b", "c", "d", "a", "e"], headingAt: 1 },
  ],
  [
    "up over the heading",
    headed,
    "d",
    3,
    -3 * ROW - HEADING,
    { keys: ["d", "a", "b", "c", "e"], headingAt: 3 },
  ],
  [
    "right under the heading",
    headed,
    "b",
    1,
    HEADING,
    { keys: ["a", "b", "c", "d", "e"], headingAt: 1 },
  ],
] as const satisfies readonly (readonly [string, Order, string, number, number, Order])[]) {
  test(`no row moves as one dragged ${name} lands (#3358)`, async () => {
    const list = await mount(order, moveTo);
    list.lift(key, index);
    await list.settle();
    list.move(by);
    list.release();
    list.renders.length = 0;
    assert.deepEqual(await land(list), placesOf(landed));
    assert.deepEqual(list.renders, [], "no row renders to land");
    assert.deepEqual(list.held, [undefined, 0], "its cells slide again once it has landed");
    await list.unmount();
  });
}

test("rows land in place drop after drop (#3358)", async () => {
  const list = await mount(five, moveTo);
  let order = five;
  for (const [key, to] of [
    ["a", 3],
    ["e", 0],
    ["c", 4],
    ["a", 1],
  ] as const) {
    const from = order.keys.indexOf(key);
    list.lift(key, from);
    await list.settle();
    list.move((to - from) * ROW);
    list.release();
    order = moveTo(order, key, to, false);
    assert.deepEqual(await land(list), placesOf(order));
    assert.equal(list.drag().rowDrag.aside.get().from, -1, "the next drag can start");
  }
  await list.unmount();
});

test("a row dropped where it was, or whose drag ends, moves nothing (#3358)", async () => {
  for (const [by, canceled] of [
    [10, false],
    [2 * ROW, true],
  ] as const) {
    const list = await mount(headed, moveTo);
    list.lift("b", 1);
    await list.settle();
    list.move(by);
    list.release(canceled);
    assert.deepEqual(await land(list), placesOf(headed));
    await list.unmount();
  }
});

test("rows go back when the list doesn't take the drop (#3358)", async () => {
  const list = await mount(five, (order) => order);
  list.lift("b", 1);
  await list.settle();
  list.move(2 * ROW);
  list.release();
  await act(runJS);
  runUI();
  await list.settle();
  assert.deepEqual(list.committed()(), placesOf(five));
  await list.unmount();
});

test("a song that plays as a row lands moves no row at once (#3358)", async () => {
  const played = (order: Order): Order => ({ ...order, keys: order.keys.slice(1) });
  const list = await mount(five, (order, key, to, below) => played(moveTo(order, key, to, below)));
  list.lift("d", 3);
  await list.settle();
  list.move(-2 * ROW);
  list.release();
  const before = list.committed()();
  await act(runJS);
  const { a: _played, ...left } = before;
  assert.deepEqual(list.committed()(), left, "the rows left glide from where they stood");
  runUI();
  await list.settle();
  assert.deepEqual(list.committed()(), placesOf({ keys: ["d", "b", "c", "e"], headingAt: 0 }));
  await list.unmount();
});

test("a song that plays under a drag leaves the rows in place once it lands (#3358)", async () => {
  const list = await mount(five, moveTo);
  list.lift("d", 3);
  await list.settle();
  await list.change((order) => ({ ...order, keys: order.keys.slice(1) }));
  await list.settle();
  list.move(-ROW);
  list.release();
  await act(runJS);
  runUI();
  await list.settle();
  const { keys } = { keys: Object.entries(list.committed()()).sort(([, x], [, y]) => x - y) };
  assert.deepEqual(
    keys.map(([, top]) => top),
    [0, ROW, 2 * ROW, 3 * ROW],
  );
  await list.unmount();
});
