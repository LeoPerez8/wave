import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useState } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  drawnAt,
  drawnStyle,
  loadOnPhone,
  runJS,
  runUI,
  type DrawnStyle,
} from "../perf/dragPhone.ts";

// The editors' rows and the Playlists list's cells land as a playlist's songs do
// (`rowDragLanding.test.ts`): neither path to the screen may move one by itself (#3358).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ useRowReorder, useReorderRow }, { useListDrag, useDragCell }] = await loadOnPhone<
  [typeof import("../components/RowReorder.tsx"), typeof import("../library/listDrag.ts")]
>([
  import.meta.resolve("../components/RowReorder.tsx"),
  import.meta.resolve("../library/listDrag.ts"),
]);

interface Grip {
  onActivate: (event: object) => void;
  onUpdate: (event: object) => void;
  onDeactivate: (event: object) => void;
}
interface Drawn {
  readonly id: string;
  /** Its frame, as React lays it out. */
  readonly x: number;
  readonly y: number;
  readonly style: DrawnStyle;
}
type Places = Record<string, readonly [number, number]>;

const reorder = (ids: readonly string[], from: number, to: number): string[] => {
  const next = [...ids];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
};

const shown = async (page: () => React.ReactNode) => {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(createElement(page));
  });
  await act(async () => runUI());
  await act(runJS);
  const cells = () => tree.root.findAllByType("cell" as never).map((cell) => cell.props as Drawn);
  return {
    cells,
    committed: () => {
      const drawn = cells();
      return (): Places =>
        Object.fromEntries(
          drawn.map(({ id, x, y, style }) => [
            id,
            [Math.round(x + drawnAt(style, "X")), Math.round(y + drawnAt(style))],
          ]),
        );
    },
    unmount: () => act(async () => tree.unmount()),
  };
};
type Page = Awaited<ReturnType<typeof shown>>;

const drag = async (grip: () => Grip, x: number, y: number, canceled = false) => {
  runUI(() => grip().onActivate({ absoluteY: 0 }));
  await act(runJS);
  runUI(() => grip().onUpdate({ translationX: x, translationY: y, absoluteY: 0 }));
  await act(runJS);
  runUI(() => grip().onDeactivate({ canceled }));
};

const land = async (page: Page, lands: Places) => {
  const oldCommit = page.committed();
  const before = oldCommit();
  await act(runJS);
  const newCommit = page.committed();
  assert.deepEqual(newCommit(), before, "React's commit came first");
  runUI();
  assert.deepEqual(oldCommit(), before, "the UI thread's part came first");
  assert.deepEqual(newCommit(), before, "both are there");
  await act(runJS);
  runUI();
  assert.deepEqual(newCommit(), lands);
};

const HEIGHTS: Record<string, number> = { a: 50, b: 80, c: 50, d: 64 };

test("an editor's rows land in place, whatever their heights, drop after drop (#3358)", async () => {
  const grips = new Map<string, Grip>();
  let order = ["a", "b", "c", "d"];
  const topsOf = (ids: readonly string[]): Places => {
    let top = 0;
    return Object.fromEntries(
      ids.map((id) => {
        const at = top;
        top += HEIGHTS[id]!;
        return [id, [0, at]];
      }),
    );
  };
  const Row = ({ id, index, y, list }: { id: string; index: number; y: number; list: unknown }) => {
    const { style, handle } = useReorderRow({ id, index, reorder: list as never });
    grips.set(id, handle as never);
    return createElement("cell", { id, x: 0, y, style: drawnStyle(style) } as object);
  };
  const page = await shown(() => {
    const [ids, setIds] = useState(order);
    const list = useRowReorder({
      ids,
      move: (from, to) => setIds((was) => reorder(was, from, to)),
    });
    for (const id of ids) list.measure(id, HEIGHTS[id]!);
    const tops = topsOf(ids);
    return ids.map((id, index) =>
      createElement(Row, { key: id, id, index, y: tops[id]![1], list }),
    );
  });
  for (const [id, by, to] of [
    ["a", 140, 2],
    ["d", -200, 0],
    ["b", 60, 2],
    ["b", 5, 2],
  ] as const) {
    order = reorder(order, order.indexOf(id), to);
    await drag(() => grips.get(id)!, 0, by);
    await land(page, topsOf(order));
  }
  await drag(() => grips.get("a")!, 0, -150, true);
  await land(page, topsOf(order));
  await page.unmount();
});

for (const [name, cells, drops] of [
  [
    "list",
    { columns: 1, width: 0, height: 80 },
    [
      ["a", 0, 160, 2],
      ["e", 0, -320, 0],
      ["b", 0, 10, 1],
    ],
  ],
  [
    "grid",
    { columns: 2, width: 180, height: 230 },
    [
      ["a", 180, 230, 3],
      ["e", 0, -460, 0],
      ["c", 180, 0, 3],
    ],
  ],
] as const) {
  test(`the Playlists ${name}'s cells land in place, and no cell's frame moves (#3358)`, async () => {
    const grips = new Map<string, Grip>();
    let order = ["a", "b", "c", "d", "e"];
    const placesOf = (ids: readonly string[]): Places =>
      Object.fromEntries(
        ids.map((id, index) => [
          id,
          [(index % cells.columns) * cells.width, Math.floor(index / cells.columns) * cells.height],
        ]),
      );
    type List = ReturnType<typeof useListDrag>;
    const Cell = ({ id, index, list }: { id: string; index: number; list: List }) => {
      const { style, grip, back } = useDragCell({
        drag: list.drag,
        handlers: list.handlers,
        landings: list.landings,
        index,
        cells,
        enabled: true,
        liftedColor: undefined,
      });
      grips.set(id, grip as never);
      return createElement("cell", {
        id,
        x: (index % cells.columns) * cells.width - back.x,
        y: Math.floor(index / cells.columns) * cells.height - back.y,
        style: drawnStyle(style),
      } as object);
    };
    const page = await shown(() => {
      const [ids, setIds] = useState(order);
      const list = useListDrag({
        count: ids.length,
        cells,
        bottomInset: 0,
        initialOffset: 0,
        above: 0,
        inSight: false,
        boundary: 0,
        move: (from, to) => {
          if (from === to) return false;
          setIds((was) => reorder(was, from, to));
          return true;
        },
      });
      return ids.map((id, index) => createElement(Cell, { key: id, id, index, list }));
    });
    const frames = () => new Map(page.cells().map(({ id, x, y }) => [id, [x, y]]));
    const first = frames();
    for (const [id, x, y, to] of drops) {
      const was = order.indexOf(id);
      order = reorder(order, was, to);
      await drag(() => grips.get(id)!, x, y);
      if (was !== to) await land(page, placesOf(order));
      else {
        await act(runJS);
        runUI();
        await act(runJS);
        runUI();
        assert.deepEqual(page.committed()(), placesOf(order));
      }
      assert.deepEqual(frames(), first, "its layout transition has nothing to slide");
    }
    await page.unmount();
  });
}
