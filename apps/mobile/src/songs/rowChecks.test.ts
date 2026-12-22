import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, memo, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { createRowChecks, RowChecksContext, useRowChecked } from "./rowChecks.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

test("a new selection renders only the rows whose check flipped (#2488)", () => {
  const checks = createRowChecks();
  const renders = new Map<string, number>();
  const shown = new Map<string, boolean | undefined>();
  const Row = memo(function Row({ rowKey }: { rowKey: string }) {
    const checked = useRowChecked(rowKey, false);
    renders.set(rowKey, (renders.get(rowKey) ?? 0) + 1);
    shown.set(rowKey, checked);
    return null;
  });
  const keys = ["a", "b", "c", "d"];
  const publish = (checked: readonly string[]) =>
    act(() =>
      checks.publish((rowKey) => (keys.includes(rowKey) ? checked.includes(rowKey) : undefined)),
    );
  let renderer: ReactTestRenderer | undefined;
  try {
    publish(["a"]);
    act(() => {
      renderer = create(
        createElement(
          RowChecksContext,
          { value: checks },
          keys.map((rowKey) => createElement(Row, { key: rowKey, rowKey })),
        ),
      );
    });
    assert.deepEqual([...shown.values()], [true, false, false, false]);
    // A drag-select reaches row b, then c.
    publish(["a", "b"]);
    publish(["a", "b", "c"]);
    assert.deepEqual([...shown.values()], [true, true, true, false]);
    assert.deepEqual(Object.fromEntries(renders), { a: 1, b: 2, c: 2, d: 1 });
  } finally {
    act(() => renderer?.unmount());
  }
});

test("a row outside a selecting list, or one it doesn't know, shows its own check", () => {
  const checks = createRowChecks();
  let outside: boolean | undefined;
  let unknown: boolean | undefined;
  function Outside() {
    const checked = useRowChecked("a", true);
    useLayoutEffect(() => {
      outside = checked;
    });
    return null;
  }
  function Unknown() {
    const checked = useRowChecked("z", true);
    useLayoutEffect(() => {
      unknown = checked;
    });
    return null;
  }
  act(() => checks.publish((rowKey) => (rowKey === "a" ? false : undefined)));
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(
        createElement(
          "view",
          null,
          createElement(Outside),
          createElement(RowChecksContext, { value: checks }, createElement(Unknown)),
        ),
      );
    });
    assert.equal(outside, true);
    assert.equal(unknown, true);
  } finally {
    act(() => renderer?.unmount());
  }
});
