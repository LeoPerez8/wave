import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const native = stubModule(`
  export const listeners = new Set();
  export const AppState = {
    addEventListener: (_, listener) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
  };
`);
const [{ useLastDefined, useLocalDay }, { listeners }] = await loadWithStubs<
  [typeof import("./useLocalDay.ts"), { listeners: Set<(state: string) => void> }]
>([import.meta.resolve("./useLocalDay.ts"), native], { "react-native": native });
const foreground = (state: string) => act(() => listeners.forEach((listener) => listener(state)));

test("the Home recent-list day changes just after local midnight while mounted", (t) => {
  const midnight = new Date(2026, 10, 21).getTime();
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: midnight - 60_000 });
  const days: string[] = [];
  function Reader() {
    const { day, time } = useLocalDay();
    days.push(day);
    assert.equal(new Date(time).toDateString(), day);
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(createElement(Reader));
    });
    assert.equal(days.at(-1), new Date(midnight - 60_000).toDateString());
    act(() => t.mock.timers.tick(61_000));
    assert.equal(days.at(-1), new Date(midnight + 1_000).toDateString());
  } finally {
    act(() => renderer?.unmount());
    t.mock.timers.reset();
  }
});

test("the day changes as Wave comes back after a sleep through midnight, which holds timers", (t) => {
  const evening = new Date(2026, 10, 21, 22).getTime();
  const morning = new Date(2026, 10, 22, 7).getTime();
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: evening });
  const days: string[] = [];
  function Reader() {
    days.push(useLocalDay().day);
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(createElement(Reader));
    });
    foreground("background");
    foreground("active");
    assert.equal(days.length, 1, "the same day draws nothing again");

    t.mock.timers.setTime(morning);
    foreground("background");
    assert.equal(days.at(-1), new Date(evening).toDateString());
    foreground("active");
    assert.equal(days.at(-1), new Date(morning).toDateString());

    act(() => t.mock.timers.tick(18 * 60 * 60 * 1000));
    assert.equal(days.at(-1), new Date(2026, 10, 23).toDateString(), "and at the next midnight");
  } finally {
    act(() => renderer?.unmount());
    t.mock.timers.reset();
  }
  assert.equal(listeners.size, 0);
});

test("a list read again keeps showing its last result until the new one arrives", () => {
  const seen: (string | undefined)[] = [];
  function Reader({ value }: { value: string | undefined }) {
    seen.push(useLastDefined(value));
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(createElement(Reader, { value: undefined }));
    });
    assert.equal(seen.at(-1), undefined);
    act(() => renderer?.update(createElement(Reader, { value: "yesterday" })));
    assert.equal(seen.at(-1), "yesterday");
    act(() => renderer?.update(createElement(Reader, { value: undefined })));
    assert.equal(seen.at(-1), "yesterday");
    act(() => renderer?.update(createElement(Reader, { value: "today" })));
    assert.equal(seen.at(-1), "today");
  } finally {
    act(() => renderer?.unmount());
  }
});
